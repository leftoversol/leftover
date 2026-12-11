import { useConnect } from '@wallet-standard/react';
import type { UiWallet, UiWalletAccount } from '@wallet-standard/react';
import { useEffect, useRef, useState } from 'react';
import { sol } from './format.ts';
import { IconCheckCircle, IconExternal } from './icons.tsx';
import { PROGRAMS, reclaimer } from './reclaim.ts';
import { INSTALL, isMobile, MWA_NAME, openIn } from './wallets.ts';

type Pick = (wallet: UiWallet, account: UiWalletAccount) => void;

export function Landing({ wallets, chain, onConnected }: { wallets: readonly UiWallet[]; chain: string; onConnected: Pick }) {
  return (
    <div className="landing">
      <section className="hero" aria-labelledby="hero-title">
        <h1 id="hero-title">Get back the SOL locked in your token accounts</h1>
        <p className="lede">
          Every token in your wallet sits in an account that holds a small SOL deposit, called rent. On 9&nbsp;December&nbsp;2026
          Solana cut that deposit by about half, so older accounts hold extra you can take back, and empty ones return all
          of it.
        </p>
        <Total />
        <Connect wallets={wallets} chain={chain} onConnected={onConnected} />
        <p className="fee-line">0.999% fee.</p>
        <div className="callout">
          <IconCheckCircle />
          <ul className="trust" aria-label="What Leftover promises">
            <li>Keys stay in your wallet</li>
            <li>Token balances stay the same</li>
            <li>Never asks for a seed phrase</li>
            <li>Open source</li>
          </ul>
        </div>
      </section>

      <section className="section" aria-labelledby="steps-title">
        <h2 className="section-label" id="steps-title">
          How it works
        </h2>
        <ol className="steps">
          <li>Connect your wallet</li>
          <li>See every account and the fee</li>
          <li>Approve in your wallet</li>
        </ol>
      </section>

      <WhatYouSign />
    </div>
  );
}

type Stats = { lamports: string; usd: number; claims: number };
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

/** What has come back through Leftover so far, from /api/stats. Its space is held while it loads; it disappears if that fails. */
function Total() {
  const [stats, setStats] = useState<Stats | 'loading' | 'none'>('loading');
  useEffect(() => {
    const abort = new AbortController();
    fetch('/api/stats', { signal: abort.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((body: Stats | null) =>
        setStats(body && body.claims > 0 && body.usd >= 1 && /^\d+$/.test(body.lamports) ? body : 'none'),
      )
      .catch(() => abort.signal.aborted || setStats('none'));
    return () => abort.abort();
  }, []);

  if (stats === 'none') return null;
  const loading = stats === 'loading';
  return (
    <div className="figure total" aria-hidden={loading || undefined} data-loading={loading || undefined}>
      <span className="figure-label">Returned through Leftover so far</span>
      <span className="figure-value" title={loading ? undefined : `${sol(BigInt(stats.lamports), 9)} SOL, in dollars at the current SOL price`}>
        {/* Rounded down, like every amount on the page. */}
        <span>{loading ? '$0' : usd.format(Math.floor(stats.usd))}</span>
        <span className="unit">{loading ? '0 SOL' : `${sol(BigInt(stats.lamports), 2)} SOL`}</span>
      </span>
    </div>
  );
}

const SIGNED = [
  { name: 'Token program', address: PROGRAMS.token, calls: ['CloseAccount', 'WithdrawExcessLamports', 'SyncNative'] },
  { name: 'Token-2022 program', address: PROGRAMS.token2022, calls: ['CloseAccount', 'WithdrawExcessLamports', 'SyncNative'] },
  { name: 'Associated Token Account program', address: PROGRAMS.associatedToken, calls: ['CreateIdempotent'] },
  { name: 'System program', address: PROGRAMS.system, calls: ['Transfer'] },
  { name: 'Compute Budget program', address: PROGRAMS.computeBudget, calls: ['SetComputeUnitLimit'] },
];

/** The programs every transaction calls, and where the fee goes. The list is checked against the built transactions in src/core/batches.test.ts. */
function WhatYouSign() {
  return (
    <section className="section" aria-labelledby="sign-title">
      <h2 className="section-label" id="sign-title">
        What you sign
      </h2>
      <p>Leftover builds each transaction in your browser. It calls these programs and no others.</p>
      <dl className="programs">
        {SIGNED.map((program) => (
          <div key={program.address}>
            <dt>{program.name}</dt>
            <dd>
              <span className="calls">
                {program.calls.map((call, i) => (
                  <span key={call}>
                    {i > 0 && ', '}
                    <code>{call}</code>
                  </span>
                ))}
              </span>
              <Explorer address={program.address} />
            </dd>
          </div>
        ))}
        <div>
          <dt>Fee</dt>
          <dd>
            <span className="calls">
              Each transaction ends with a transfer of 0.999% of what it returns, plus its 0.00001 SOL network fee
              {reclaimer.feeWallet ? ', to this address:' : '.'}
            </span>
            {reclaimer.feeWallet && <Explorer address={reclaimer.feeWallet} />}
          </dd>
        </div>
        <div>
          <dt>Network fee</dt>
          <dd>
            <span className="calls">
              Leftover pays it upfront, so a wallet with no SOL can still claim. Its payer signs after you, and no
              instruction uses it{reclaimer.payer ? ':' : '.'}
            </span>
            {reclaimer.payer && <Explorer address={reclaimer.payer} />}
          </dd>
        </div>
      </dl>
      <p className="hint">
        Rewrapping a wrapped SOL account adds <code>CreateIdempotent</code>, <code>SyncNative</code> and a{' '}
        <code>Transfer</code> that puts its SOL back.
      </p>
    </section>
  );
}

function Explorer({ address }: { address: string }) {
  return (
    <a className="explorer" href={`https://solscan.io/account/${address}`}>
      <span className="address">{address}</span>
      <IconExternal />
      <span className="sr-only">, on Solscan</span>
    </a>
  );
}

function Connect({ wallets, chain, onConnected }: { wallets: readonly UiWallet[]; chain: string; onConnected: Pick }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  function openPicker() {
    setError(null);
    setOpen(true);
    // The picker replaces the button, so move focus into it.
    requestAnimationFrame(() => listRef.current?.querySelector<HTMLElement>('button, h2')?.focus());
  }

  function closePicker() {
    setOpen(false);
    // And back again, so Cancel doesn't drop focus to the top of the page.
    requestAnimationFrame(() => buttonRef.current?.focus());
  }

  if (!open) {
    return (
      <div className="connect">
        <button type="button" className="button primary claim-button" ref={buttonRef} onClick={openPicker}>
          Connect wallet
        </button>
      </div>
    );
  }

  // A phone browser with no wallet of its own: the wallet apps' own browsers can connect.
  const phone = isMobile(navigator.userAgent, navigator.maxTouchPoints) && wallets.every((w) => w.name === MWA_NAME);

  if (wallets.length === 0) {
    return (
      <div className="connect panel" ref={listRef}>
        <h2 className="panel-title" tabIndex={-1}>
          {phone ? 'Open this page in your wallet app' : 'No Solana wallet found'}
        </h2>
        {phone && <OpenIn />}
        <Install lead={phone ? 'No wallet app yet? Install one:' : 'Install one in this browser, then reload this page:'} />
        <div className="actions">
          {!phone && (
            <button type="button" className="button" onClick={() => location.reload()}>
              Reload page
            </button>
          )}
          <button type="button" className="button quiet" onClick={closePicker}>
            Cancel
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="connect panel" ref={listRef} role="group" aria-labelledby="picker-title">
      <h2 className="panel-title" id="picker-title">
        Choose a wallet
      </h2>
      <ul className="wallets">
        {wallets.map((wallet) => (
          <li key={wallet.name}>
            <WalletButton wallet={wallet} chain={chain} onConnected={onConnected} onError={setError} />
          </li>
        ))}
      </ul>
      {error && (
        <p className="notice error" role="alert">
          {error}
        </p>
      )}
      {phone && (
        <>
          <p className="panel-or">Or open this page in your wallet app</p>
          <OpenIn />
        </>
      )}
      <div className="actions">
        <button type="button" className="button quiet" onClick={closePicker}>
          Cancel
        </button>
      </div>
    </div>
  );
}

function WalletButton({
  wallet,
  chain,
  onConnected,
  onError,
}: {
  wallet: UiWallet;
  chain: string;
  onConnected: Pick;
  onError: (message: string | null) => void;
}) {
  const [connecting, connect] = useConnect(wallet);

  async function choose() {
    if (connecting) return;
    onError(null);
    try {
      const accounts = await connect();
      const account = accounts.find(
        (a) => a.chains.includes(chain as `${string}:${string}`) && a.features.includes('solana:signTransaction'),
      );
      if (!account) {
        onError(`${wallet.name} connected but shared no Solana account Leftover can use. Pick a Solana mainnet account in ${wallet.name} and try again.`);
        return;
      }
      onConnected(wallet, account);
    } catch {
      onError(`${wallet.name} didn't connect. The request was declined or closed, and nothing was shared.`);
    }
  }

  return (
    <button type="button" className="wallet" onClick={choose} aria-disabled={connecting} aria-busy={connecting}>
      <img src={wallet.icon} alt="" width={28} height={28} />
      <span className="wallet-name">{wallet.name}</span>
      <span className="wallet-state">{connecting ? 'Check your wallet…' : 'Connect'}</span>
    </button>
  );
}

function OpenIn() {
  return (
    <div className="open-in">
      {openIn(location.href, location.origin).map((wallet) => (
        <a key={wallet.name} className="button" href={wallet.url}>
          Open in {wallet.name}
        </a>
      ))}
    </div>
  );
}

function Install({ lead }: { lead: string }) {
  return (
    <div className="install">
      <span>{lead}</span>
      {INSTALL.map((wallet) => (
        <a key={wallet.name} href={wallet.url} aria-label={`Install ${wallet.name}`}>
          {wallet.name}
        </a>
      ))}
    </div>
  );
}
