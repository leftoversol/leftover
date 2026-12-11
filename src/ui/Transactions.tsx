import { useContext, useState, type JSX } from 'react';
import type { Signature } from '@solana/kit';
import { Amount } from './Amount.tsx';
import { short } from './format.ts';
import { IconCopy, IconDone, IconFailed, IconReady, IconSending, IconWaiting } from './icons.tsx';
import type { ReclaimBatch } from './reclaim.ts';
import { LamportsContext } from './units.ts';

export type Row =
  | { state: 'ready' | 'waiting' | 'signed' | 'sending' }
  | { state: 'confirming' | 'confirmed' | 'expired'; signature: Signature }
  | { state: 'failed' | 'unknown'; signature: Signature; detail: string; summary: string }
  | { state: 'rejected'; detail: string; summary: string };

const STATUS: Record<Row['state'], { label: string; tone: string; Icon: () => JSX.Element }> = {
  ready: { label: 'Ready', tone: 'idle', Icon: IconReady },
  waiting: { label: 'Waiting for your approval', tone: 'now', Icon: IconWaiting },
  signed: { label: 'Signed, not sent yet', tone: 'now', Icon: IconDone },
  sending: { label: 'Sending', tone: 'now', Icon: IconSending },
  confirming: { label: 'Confirming', tone: 'now', Icon: IconSending },
  confirmed: { label: 'Confirmed', tone: 'ok', Icon: IconDone },
  rejected: { label: 'Not sent. No fee taken', tone: 'bad', Icon: IconFailed },
  failed: { label: 'Failed. No Leftover fee taken', tone: 'bad', Icon: IconFailed },
  expired: { label: 'Expired. Nothing charged', tone: 'bad', Icon: IconFailed },
  unknown: { label: 'Status unknown', tone: 'bad', Icon: IconFailed },
};

const WHY: Partial<Record<Row['state'], string>> = {
  rejected: 'The network turned it down before it ran, so it cost nothing.',
  failed: 'It reached the chain and failed. The fee transfer failed with it, so it cost you nothing.',
  expired: 'It did not land before its blockhash expired, so nothing happened and nothing was charged.',
  unknown: 'Leftover lost track of it. Look up the signature in a block explorer before trying again.',
};

/** The transactions as a table: one row each, with a live status column. */
export function Transactions({ batches, rows }: { batches: ReclaimBatch[]; rows: Row[] }) {
  const inLamports = useContext(LamportsContext);
  return (
    <div className="txs-wrap">
      <table className="list txs" aria-labelledby="txs-title">
        <thead>
          <tr>
            <th scope="col">
              <span aria-hidden="true">#</span>
              <span className="sr-only">Transaction</span>
            </th>
            <th scope="col" className="num col-accounts">
              Accounts
            </th>
            <th scope="col" className="num">
              Returns
            </th>
            <th scope="col" className="num col-fee">
              Fee
            </th>
            <th scope="col">Status</th>
          </tr>
        </thead>
        <tbody>
          {batches.map((batch, i) => {
            const row = rows[i] ?? { state: 'ready' };
            const { label, tone, Icon } = STATUS[row.state];
            const gross = batch.items.reduce((sum, item) => sum + item.lamports, 0n);
            return (
              <tr key={i} data-tone={tone}>
                <th scope="row">{i + 1}</th>
                <td className="num col-accounts">{batch.items.length}</td>
                <td className="num">
                  <Amount value={gross} unit={false} />
                </td>
                <td className="num col-fee">
                  <Amount value={batch.fee} unit={false} />
                </td>
                <td className="status">
                  <span className="status-label">
                    <Icon />
                    {label}
                  </span>
                  {'signature' in row && <CopySignature signature={row.signature} />}
                  {WHY[row.state] && (
                    <span className="status-why">
                      {WHY[row.state]}
                      {'detail' in row && <span className="detail"> {row.detail}</span>}
                    </span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="table-note">Amounts in {inLamports ? 'lamports' : 'SOL'}. Returns are before the fee, which includes the network fee.</p>
    </div>
  );
}

function CopySignature({ signature }: { signature: Signature }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(signature);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }
  return (
    <button type="button" className="sig" onClick={copy} title={signature}>
      <span className="address">{short(signature)}</span>
      <IconCopy />
      <span className="sr-only">Copy signature</span>
      <span className="sig-copied" role="status">
        {copied ? 'Copied' : ''}
      </span>
    </button>
  );
}
