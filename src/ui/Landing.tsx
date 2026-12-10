import { useConnect } from '@wallet-standard/react';
import type { UiWallet, UiWalletAccount } from '@wallet-standard/react';
import { useRef, useState } from 'react';
import { IconDone } from './icons.tsx';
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
        <Connect wallets={wallets} chain={chain} onConnected={onConnected} />
        <p className="fee-line">0.999% fee.</p>
        <ul className="trust" aria-label="What Leftover promises">
          <li>
            <IconDone />
            Keys stay in your wallet
          </li>
          <li>
            <IconDone />
            Token balances stay the same
          </li>
          <li>
            <IconDone />
            Never asks for a seed phrase
          </li>
          <li>
            <IconDone />
            Open source
          </li>
        </ul>
      </section>

      <section className="board steps-board" aria-labelledby="steps-title">
        <h2 className="board-head" id="steps-title">
          How it works
        </h2>
        <ol className="steps">
          <li>
            <span className="flap-cell" aria-hidden="true">
              1
            </span>
            Connect your wallet
          </li>
          <li>
            <span className="flap-cell" aria-hidden="true">
              2
            </span>
            See every account and the fee
          </li>
          <li>
            <span className="flap-cell" aria-hidden="true">
              3
            </span>
            Approve in your wallet
          </li>
        </ol>
      </section>

      <details className="disclosure why">
        <summary>Why is there SOL in my token accounts?</summary>
        <p>
          Every token account holds a rent deposit. SIMD-0437 is lowering the minimum in steps, so older accounts hold
          more than they need. Each step frees a little more.
        </p>
      </details>
    </div>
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
