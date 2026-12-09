import { Amount } from './Amount.tsx';
import { count, short } from './format.ts';
import type { ReclaimItem, SkippedAccount, SkipReason } from './reclaim.ts';

const KIND: Record<ReclaimItem['kind'], string> = {
  close: 'Close, empty',
  excess: 'Withdraw surplus, keeps tokens',
  rewrap: 'Unwrap and rewrap, same balance',
};

const REASON: Record<SkipReason, string> = {
  frozen: 'Frozen by the token issuer',
  'withheld-fees': 'Holds withheld transfer fees',
  'confidential-balance': 'Has a confidential balance left',
  'wrapped-sol': 'Wrapped SOL that can’t be recreated exactly as it is',
  delegated: 'Has a delegate, which rewrapping would remove',
  'not-owner-closable': 'Another address controls closing it',
  'nothing-to-reclaim': 'Less than 0.000005 SOL above the minimum',
  unsupported: 'An account type Leftover can’t read',
};

function Address({ value }: { value: string }) {
  return (
    <span className="address" title={value}>
      {short(value)}
    </span>
  );
}

export function Accounts({ items }: { items: ReclaimItem[] }) {
  return (
    <details className="disclosure">
      <summary>
        <span>Every account included</span>
        <span className="summary-count">{count(items.length, 'account', 'accounts')}</span>
      </summary>
      <div className="table-scroll">
        <table className="list">
          <thead>
            <tr>
              <th scope="col">Account</th>
              <th scope="col">Token</th>
              <th scope="col">Action</th>
              <th scope="col" className="num">
                Returns
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.account}>
                <td>
                  <Address value={item.account} />
                </td>
                <td>
                  <Address value={item.mint} />
                </td>
                <td>
                  {KIND[item.kind]}
                  {item.wrapped !== undefined && (
                    <span className="note">
                      <Amount value={item.wrapped} /> stays wrapped
                    </span>
                  )}
                </td>
                <td className="num">
                  <Amount value={item.lamports} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

/** Open from the start when nothing can be reclaimed: then the reasons are the whole answer. */
export function Skipped({ skipped, open }: { skipped: SkippedAccount[]; open: boolean }) {
  return (
    <details className="disclosure" open={open}>
      <summary>
        <span>Skipped, left exactly as they are</span>
        <span className="summary-count">{count(skipped.length, 'account', 'accounts')}</span>
      </summary>
      <div className="table-scroll">
        <table className="list">
          <thead>
            <tr>
              <th scope="col">Account</th>
              <th scope="col">Token</th>
              <th scope="col">Why</th>
            </tr>
          </thead>
          <tbody>
            {skipped.map((s) => (
              <tr key={s.account}>
                <td>
                  <Address value={s.account} />
                </td>
                <td>
                  <Address value={s.mint} />
                </td>
                <td>{REASON[s.reason]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
