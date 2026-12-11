import { useSignTransactions } from '@solana/react';
import type { UiWalletAccount } from '@wallet-standard/react';
import { address, type Address } from '@solana/kit';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { Accounts, Skipped } from './Accounts.tsx';
import { Amount } from './Amount.tsx';
import { declinedInWallet, errorSummary, explainError, refusedByNode, signatureOf, transactionError } from './chain.ts';
import { IconCopy } from './icons.tsx';
import { count, short, sol } from './format.ts';
import { NETWORK_FEE, reclaimer, rentShortfall, type ReclaimBatch, type ReclaimItem, type ScanResult } from './reclaim.ts';
import { Transactions, type Row } from './Transactions.tsx';
import { LamportsContext } from './units.ts';

/** balance and rentMinimum: the wallet must end every transaction with at least the rent minimum (rentShortfall). */
type Loaded = { scan: ScanResult; batches: ReclaimBatch[]; balance: bigint; rentMinimum: bigint };
type Phase =
  | { kind: 'scanning' }
  | { kind: 'scan-failed'; detail: string; summary: string }
  // failedCheck: the check before signing found a batch that would fail, so only a new scan is offered.
  | ({ kind: 'review'; notice?: string; failedCheck?: { notice: string; summary: string } } & Loaded)
  | ({ kind: 'checking' } & Loaded)
  | ({ kind: 'signing' | 'running' | 'finished'; rows: Row[] } & Loaded);

/** What the transactions charge in all (0.999% plus the network fee of each) and what the owner keeps. */
function totals(scan: ScanResult, batches: ReclaimBatch[]) {
  const fee = batches.reduce((sum, batch) => sum + batch.fee, 0n);
  return { fee, net: scan.gross - fee };
}

/** Lamports rounded up to the next 0.000001 SOL, so an amount to add is never understated. */
const roundUp = (lamports: bigint) => ((lamports + 999n) / 1000n) * 1000n;

/** What the screen says about an error, and the raw error for support: in the console and behind "Copy error details". */
function failure(error: unknown) {
  console.error(error);
  return { detail: explainError(error), summary: errorSummary(error) };
}

async function load(owner: Address): Promise<Phase> {
  try {
    const [scan, balance, rentMinimum] = await Promise.all([reclaimer.scan(owner), reclaimer.balance(owner), reclaimer.rentMinimum()]);
    const batches = scan.items.length ? await reclaimer.prepare(scan) : [];
    return { kind: 'review', scan, batches, balance, rentMinimum };
  } catch (error) {
    return { kind: 'scan-failed', ...failure(error) };
  }
}

export function Session({ account, chain, walletName }: { account: UiWalletAccount; chain: `solana:${string}`; walletName: string }) {
  const signTransactions = useSignTransactions(account, chain);
  const [phase, setPhase] = useState<Phase>({ kind: 'scanning' });
  const [inLamports, setInLamports] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const owner = address(account.address);

  useEffect(() => {
    let current = true;
    void load(owner).then((next) => current && setPhase(next));
    return () => {
      current = false;
    };
  }, [owner]);

  function rescan() {
    setPhase({ kind: 'scanning' });
    void load(owner).then(setPhase);
  }

  // Each new phase gets its own heading; move focus there so keyboard and screen reader users follow along.
  // Scanning, signing, sending and a declined signature keep the view where the reader pressed the button, and only
  // catch focus the unmounted button dropped: a wallet that opens its own dialog in the page may hold it by now.
  const stayInView =
    phase.kind === 'scanning' ||
    phase.kind === 'checking' ||
    phase.kind === 'signing' ||
    phase.kind === 'running' ||
    (phase.kind === 'review' && !!(phase.notice || phase.failedCheck));
  useEffect(() => {
    const dropped = !document.activeElement || document.activeElement === document.body;
    if (!stayInView || dropped) headingRef.current?.focus({ preventScroll: stayInView });
  }, [phase.kind, stayInView]);

  async function sign({ scan, balance, rentMinimum }: Loaded) {
    let batches: ReclaimBatch[];
    try {
      // Fresh transactions: the ones built for review may carry a blockhash that has since expired.
      batches = await reclaimer.prepare(scan);
    } catch (error) {
      setPhase({ kind: 'scan-failed', ...failure(error) });
      return;
    }
    // A batch that fails simulation would also fail in the wallet's own check, which some wallets show as a
    // malicious-site warning. Find it here and explain it instead of opening the wallet.
    setPhase({ kind: 'checking', scan, batches, balance, rentMinimum });
    const blocked = (notice: string, summary: string) => setPhase({ kind: 'review', scan, batches, balance, rentMinimum, failedCheck: { notice, summary } });
    try {
      const results = await Promise.all(batches.map((batch) => reclaimer.simulate(batch)));
      const first = results.findIndex((result) => result !== null);
      if (first !== -1) {
        results.forEach((result) => result && console.error(result));
        const which = batches.length === 1 ? 'the transaction' : `transaction ${first + 1}`;
        return blocked(
          `A test run shows ${which} would fail, so Leftover didn't open ${walletName}. ${explainError(results[first])}`,
          results.flatMap((result, i) => (result ? [`Transaction ${i + 1}: ${errorSummary(result)}`] : [])).join('\n'),
        );
      }
    } catch (error) {
      const { detail, summary } = failure(error);
      return blocked(`The test run before signing didn't finish, so Leftover didn't open ${walletName}. ${detail}`, summary);
    }

    const rows: Row[] = batches.map(() => ({ state: 'waiting' }));
    const show = (kind: 'signing' | 'running') => setPhase({ kind, scan, batches, balance, rentMinimum, rows: [...rows] });
    const declined = () =>
      setPhase({
        kind: 'review',
        scan,
        batches,
        balance,
        rentMinimum,
        notice: `${walletName} didn't sign. Nothing was sent and nothing was charged.`,
      });

    // All batches share one blockhash, so every signature is collected before the first send.
    show('signing');
    const signed: Uint8Array[] = [];
    try {
      const all = await signTransactions(...batches.map((batch) => ({ transaction: batch.transaction })));
      all.forEach((output, i) => (signed[i] = output.signedTransaction));
    } catch (error) {
      if (batches.length === 1 || declinedInWallet(error)) return declined();
      // Some wallets sign one transaction per request; ask for them one at a time.
      for (const [i, batch] of batches.entries()) {
        try {
          const [output] = await signTransactions({ transaction: batch.transaction });
          signed[i] = output.signedTransaction;
          rows[i] = { state: 'signed' };
          show('signing');
        } catch {
          return declined();
        }
      }
    }

    batches.forEach((_, i) => (rows[i] = { state: 'sending' }));
    show('running');
    const signatures = await Promise.all(
      signed.map(async (bytes, i) => {
        try {
          const signature = await reclaimer.send(bytes);
          rows[i] = { state: 'confirming', signature };
          return signature;
        } catch (error) {
          // Unless a node refused it, the answer was lost rather than the transaction: watch for it landing.
          const signature = refusedByNode(error) ? null : signatureOf(bytes);
          rows[i] = signature ? { state: 'confirming', signature } : { state: 'rejected', ...failure(error) };
          return signature;
        } finally {
          show('running');
        }
      }),
    );
    await Promise.all(
      signatures.map(async (signature, i) => {
        if (!signature) return;
        try {
          const outcome = await reclaimer.confirm(signature, batches[i].lastValidBlockHeight);
          rows[i] =
            outcome.status === 'failed'
              ? { state: 'failed', signature, ...failure(transactionError(outcome.err)) }
              : { state: outcome.status, signature };
        } catch (error) {
          rows[i] = { state: 'unknown', signature, ...failure(error) };
        }
        show('running');
      }),
    );
    setPhase({ kind: 'finished', scan, batches, balance, rentMinimum, rows: [...rows] });
  }

  return (
    <LamportsContext.Provider value={inLamports}>
      <div className="session">
        <Header phase={phase} owner={account.address} headingRef={headingRef} onRetry={rescan} />
        <p className="sr-only" role="status">
          {announcement(phase, walletName)}
        </p>

        {phase.kind !== 'scanning' && phase.kind !== 'scan-failed' && (
          <Details
            phase={phase}
            inLamports={inLamports}
            setInLamports={setInLamports}
            walletName={walletName}
            onSign={() => void sign(phase)}
            onRescan={rescan}
          />
        )}
      </div>
    </LamportsContext.Provider>
  );
}

/** What the status region says for each phase; kept in one always-rendered region so every change is read out. */
function announcement(phase: Phase, walletName: string): string {
  switch (phase.kind) {
    case 'scanning':
      return 'Reading your token accounts.';
    case 'scan-failed':
      return 'Unable to read your token accounts.';
    case 'checking':
      return 'Testing the transactions before signing.';
    case 'review':
      return phase.notice ?? phase.failedCheck?.notice ?? (phase.scan.items.length ? `${sol(totals(phase.scan, phase.batches).net)} SOL to get back.` : 'Nothing to reclaim.');
    case 'signing':
      return `Waiting for ${walletName} to sign.`;
    case 'running':
    case 'finished': {
      const done = phase.rows.filter((r) => r.state === 'confirmed').length;
      const verb = phase.kind === 'running' ? 'confirmed so far' : 'confirmed';
      return `${done} of ${count(phase.batches.length, 'transaction', 'transactions')} ${verb}.`;
    }
  }
}

/** "Transaction 3" or "Transactions 3 and 5" or "Transactions 1, 3 and 5". */
function list(numbers: string[], one: string, many: string) {
  if (numbers.length === 1) return `${one} ${numbers[0]}`;
  return `${many} ${numbers.slice(0, -1).join(', ')} and ${numbers[numbers.length - 1]}`;
}

/** Which transactions did not land, keeping apart the ones whose outcome is unknown: they may still have charged. */
function partialLede(rows: Row[]) {
  const numbers = (keep: (row: Row) => boolean) => rows.flatMap((row, i) => (keep(row) ? [`${i + 1}`] : []));
  const missed = numbers((r) => r.state !== 'confirmed' && r.state !== 'unknown');
  const unknown = numbers((r) => r.state === 'unknown');
  return [
    missed.length ? `${list(missed, 'Transaction', 'Transactions')} didn't go through and took no Leftover fee.` : '',
    unknown.length
      ? `Leftover couldn't tell whether ${list(unknown, 'transaction', 'transactions')} went through. Check ${unknown.length === 1 ? 'its signature' : 'their signatures'} before you retry.`
      : '',
  ]
    .filter(Boolean)
    .join(' ');
}

function landed(batches: ReclaimBatch[], rows: Row[]) {
  return batches.reduce(
    (sum, batch, i) =>
      rows[i]?.state === 'confirmed' ? sum + batch.items.reduce((s, item) => s + item.lamports, 0n) - batch.fee : sum,
    0n,
  );
}

function Header({
  phase,
  owner,
  headingRef,
  onRetry,
}: {
  phase: Phase;
  owner: string;
  headingRef: RefObject<HTMLHeadingElement | null>;
  onRetry: () => void;
}) {
  const heading = (text: string) => (
    <h1 className="phase-title" ref={headingRef} tabIndex={-1}>
      {text}
    </h1>
  );

  if (phase.kind === 'scanning') {
    return (
      <header className="phase" aria-busy="true">
        {heading('Reading your token accounts')}
        <p className="lede">
          Looking up every token account owned by <span className="address">{short(owner)}</span>. This only reads; nothing
          is signed.
        </p>
        <div className="figure" aria-hidden="true">
          <span className="figure-label">You receive</span>
          <span className="figure-value">
            <span className="figure-wait" />
          </span>
        </div>
      </header>
    );
  }

  if (phase.kind === 'scan-failed') {
    return (
      <header className="phase">
        {heading('Unable to read your token accounts')}
        <p className="lede">{phase.detail} Nothing was signed or sent. Try again in a moment.</p>
        <div className="actions">
          <button type="button" className="button primary" onClick={onRetry}>
            Try again
          </button>
          <CopyDetails text={phase.summary} />
        </div>
      </header>
    );
  }

  const { scan, batches } = phase;
  const total = scan.items.length + scan.skipped.length;

  if (scan.items.length === 0) {
    return (
      <header className="phase">
        {heading('Nothing to reclaim')}
        <p className="lede">
          {total === 0 ? (
            <>
              <span className="address">{short(owner)}</span> has no token accounts, so there is no rent to get back.
            </>
          ) : (
            <>
              None of the {count(total, 'token account', 'token accounts')} owned by{' '}
              <span className="address">{short(owner)}</span> has rent Leftover can return. The list below gives the
              reason for each.
            </>
          )}
        </p>
      </header>
    );
  }

  if (phase.kind === 'running' || phase.kind === 'finished') {
    const done = phase.rows.filter((r) => r.state === 'confirmed').length;
    const back = landed(batches, phase.rows);
    const all = done === batches.length;
    const title =
      phase.kind === 'running'
        ? 'Sending your transactions'
        : all
          ? 'Done. The SOL is back in your wallet'
          : done === 0
            ? 'No transaction went through'
            : `${done} of ${batches.length} transactions went through`;
    return (
      <header className="phase">
        {heading(title)}
        <Figure label={phase.kind === 'running' ? 'Back in your wallet so far' : 'Back in your wallet'} value={back} />
        <p className="lede">
          {phase.kind === 'running'
            ? `${done} of ${count(batches.length, 'transaction', 'transactions')} confirmed.`
            : all
              ? `${count(batches.length, 'transaction', 'transactions')} confirmed, ${count(scan.items.length, 'account', 'accounts')} reclaimed. Leftover's fee was ${sol(totals(scan, batches).fee)} SOL, network fee included.`
              : partialLede(phase.rows)}
        </p>
      </header>
    );
  }

  const { fee, net } = totals(scan, batches);
  return (
    <header className="phase">
      {heading('What you can get back')}
      <Figure label="You receive" value={net} />
      <p className="lede">
        From {count(scan.items.length, 'token account', 'token accounts')}, after Leftover's fee of <Amount value={fee} />, network fee
        included.
      </p>
    </header>
  );
}

/** The one amount that matters on a step, always in SOL: the "Show lamports" switch leaves it alone. */
function Figure({ label, value }: { label: string; value: bigint }) {
  return (
    <p className="figure">
      <span className="figure-label">{label}</span>
      <span className="figure-value">
        {sol(value)} <span className="unit">SOL</span>
      </span>
    </p>
  );
}

function Details({
  phase,
  inLamports,
  setInLamports,
  walletName,
  onSign,
  onRescan,
}: {
  phase: Extract<Phase, { scan: ScanResult }>;
  inLamports: boolean;
  setInLamports: (value: boolean) => void;
  walletName: string;
  onSign: () => void;
  onRescan: () => void;
}) {
  const { scan, batches } = phase;
  const rows: Row[] = 'rows' in phase ? phase.rows : batches.map(() => ({ state: 'ready' }));
  const { fee, net } = totals(scan, batches);
  const shortfall = rentShortfall(phase.balance, batches, phase.rentMinimum);
  const ofKind = (kind: ReclaimItem['kind']) => scan.items.filter((i) => i.kind === kind);
  const closes = ofKind('close');
  const excess = ofKind('excess');
  const rewraps = ofKind('rewrap');
  const sum = (items: typeof scan.items) => items.reduce((s, i) => s + i.lamports, 0n);
  const failed = phase.kind === 'finished' && rows.some((r) => r.state !== 'confirmed');

  const breakdown = scan.items.length > 0 && !('rows' in phase && phase.kind !== 'signing');
  const action = (
    <>
      {phase.kind === 'review' && !phase.failedCheck && scan.items.length > 0 && shortfall > 0n && (
        <div className="claim">
          <p className="notice error" role="alert">
            This wallet would end with less than {sol(phase.rentMinimum)} SOL, the small amount Solana keeps in every
            account, so the claim can't go through yet. Add at least {sol(roundUp(shortfall))} SOL to the wallet, then scan
            again.
          </p>
          <button type="button" className="button" onClick={onRescan}>
            Scan again
          </button>
        </div>
      )}

      {phase.kind === 'review' && phase.failedCheck && (
        <div className="claim">
          <p className="notice error" role="alert">
            {phase.failedCheck.notice}
          </p>
          <button type="button" className="button primary claim-button" onClick={onRescan}>
            Scan again
          </button>
          <CopyDetails text={phase.failedCheck.summary} />
        </div>
      )}

      {phase.kind === 'checking' && (
        <div className="claim">
          <p className="notice">Testing the transactions before {walletName} asks you to approve them.</p>
        </div>
      )}

      {phase.kind === 'review' && !phase.failedCheck && scan.items.length > 0 && shortfall === 0n && (
        <div className="claim">
          {phase.notice && (
            <p className="notice error" role="alert">
              {phase.notice}
            </p>
          )}
          <button type="button" className="button primary claim-button" onClick={onSign}>
            Claim {sol(net)} SOL
          </button>
          <p className="hint">
            {walletName} asks you to approve {count(batches.length, 'transaction', 'transactions')}
            {rewraps.length > 0 ? ' and shows SOL going back into your wrapped SOL account' : ''}. Leftover then signs
            each one to pay its network fee.
          </p>
        </div>
      )}

      {phase.kind === 'signing' && (
        <div className="claim">
          <p className="notice">
            Check {walletName}. It is asking you to approve {count(batches.length, 'transaction', 'transactions')}.
          </p>
        </div>
      )}

      {phase.kind === 'running' && (
        <div className="claim">
          <p className="hint">Keep this page open until every transaction shows a result.</p>
        </div>
      )}

      {phase.kind === 'finished' && (
        <div className="claim">
          <button type="button" className={failed ? 'button primary claim-button' : 'button'} onClick={onRescan}>
            {failed ? 'Try the rest again' : 'Scan again'}
          </button>
          {rows.some((r) => 'summary' in r) && (
            <CopyDetails
              text={rows.flatMap((r, i) => ('summary' in r ? [`Transaction ${i + 1}: ${r.summary}`] : [])).join('\n')}
            />
          )}
        </div>
      )}
    </>
  );

  return (
    <>
      {action}

      {breakdown && (
        <section className="block" aria-labelledby="summary-title">
          <div className="block-head">
            <h2 id="summary-title">Breakdown</h2>
            <label className="switch">
              <input type="checkbox" checked={inLamports} onChange={(e) => setInLamports(e.target.checked)} />
              <span>Show lamports</span>
            </label>
          </div>
          <dl className="ledger">
            {closes.length > 0 && (
              <div>
                <dt>
                  {count(closes.length, 'empty account', 'empty accounts')}
                  <span className="note">Closed</span>
                </dt>
                <dd>
                  <Amount value={sum(closes)} />
                </dd>
              </div>
            )}
            {excess.length > 0 && (
              <div>
                <dt>
                  {count(excess.length, 'account with tokens', 'accounts with tokens')}
                  <span className="note">Tokens stay, surplus rent comes back</span>
                </dt>
                <dd>
                  <Amount value={sum(excess)} />
                </dd>
              </div>
            )}
            {rewraps.length > 0 && (
              <div>
                <dt>
                  {count(rewraps.length, 'wrapped SOL account', 'wrapped SOL accounts')}
                  <span className="note">Unwrapped and rewrapped, balance unchanged</span>
                </dt>
                <dd>
                  <Amount value={sum(rewraps)} />
                </dd>
              </div>
            )}
            <div>
              <dt>
                Leftover fee
                <span className="note">
                  0.999% of what comes back, plus the {sol(NETWORK_FEE)} SOL network fee of each transaction
                </span>
              </dt>
              <dd>
                <span className="minus" aria-hidden="true">
                  −
                </span>
                <span className="sr-only">minus </span>
                <Amount value={fee} />
              </dd>
            </div>
            <div className="ledger-total">
              <dt>You receive</dt>
              <dd>
                <Amount value={net} />
              </dd>
            </div>
          </dl>
        </section>
      )}

      {batches.length > 0 && (
        <section className="block" aria-labelledby="txs-title">
          <div className="block-head">
            <h2 id="txs-title">Transactions</h2>
          </div>
          <Transactions batches={batches} rows={rows} />
          <details className="disclosure inside">
            <summary>What each transaction does</summary>
            <ul>
              <li>Closes each empty account, sending its rent to you.</li>
              <li>Withdraws the surplus rent from each account that keeps its tokens.</li>
              {rewraps.length > 0 && (
                <li>Unwraps each wrapped SOL account and wraps the same amount again at the same address.</li>
              )}
              <li>
                Sends its share of the fee, network fee included
                {reclaimer.feeWallet ? (
                  <>
                    , to <span className="address" title={reclaimer.feeWallet}>{short(reclaimer.feeWallet)}</span>
                  </>
                ) : null}
                .
              </li>
            </ul>
            <p>
              Nothing else runs. Every token balance ends where it started, and nothing is approved or delegated. Leftover
              signs after you only to pay the network fee; no instruction uses its account.
            </p>
          </details>
        </section>
      )}

      {(scan.items.length > 0 || scan.skipped.length > 0) && (
        <section className="block" aria-label="Accounts">
          {scan.items.length > 0 && <Accounts items={scan.items} />}
          {scan.skipped.length > 0 && <Skipped skipped={scan.skipped} open={scan.items.length === 0} />}
        </section>
      )}
    </>
  );
}

/** Copies the raw error for a bug report; the screen itself only shows the plain sentence. */
function CopyDetails({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }
  return (
    <button type="button" className="button quiet copy-details" data-copied={copied || undefined} onClick={copy}>
      <IconCopy />
      {/* Both labels share one cell, so the button keeps its width when "Copied" shows. */}
      <span className="copy-swap">
        <span className="copy-label">Copy error details</span>
        <span className="sig-copied" role="status">
          {copied ? 'Copied' : ''}
        </span>
      </span>
    </button>
  );
}
