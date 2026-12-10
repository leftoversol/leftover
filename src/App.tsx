import { useDisconnect, useWallets, type UiWallet, type UiWalletAccount } from '@wallet-standard/react';
import { useState } from 'react';
import { MOCK_WALLET_NAME } from './ui/dev/wallet.ts';
import { scenario } from './ui/dev/mock.ts';
import { short } from './ui/format.ts';
import { IconCode } from './ui/icons.tsx';
import { Landing } from './ui/Landing.tsx';
import { Logo } from './ui/Logo.tsx';
import { Session } from './ui/Session.tsx';

const CHAIN = 'solana:mainnet';
// shortcut: no repository URL exists yet; set it here once the repo is public and the footer link appears.
const SOURCE_URL = 'https://github.com/leftoversol/leftover';

// With ?mock in dev, only the mock wallet is offered, so a real extension in the browser is never touched.
const usable = (wallet: UiWallet) =>
  wallet.chains.includes(CHAIN) &&
  wallet.features.includes('solana:signTransaction') &&
  (!(import.meta.env.DEV && scenario) || wallet.name === MOCK_WALLET_NAME);

export default function App() {
  const wallets = useWallets().filter(usable);
  const [chosen, setChosen] = useState<{ wallet: string; account: string } | null>(null);
  // Read the live objects on every render, so an account the wallet stops sharing ends the session.
  const wallet = wallets.find((w) => w.name === chosen?.wallet);
  const account = wallet?.accounts.find(
    (a) => a.address === chosen?.account && a.chains.includes(CHAIN) && a.features.includes('solana:signTransaction'),
  );

  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <header className="top">
        <div className="top-inner">
          <a href="/" className="home" aria-label="Leftover, home">
            <Logo />
          </a>
          {wallet && account ? (
            <Connected wallet={wallet} account={account} onDone={() => setChosen(null)} />
          ) : (
            SOURCE_URL && (
              <a className="button quiet" href={SOURCE_URL}>
                <IconCode />
                Source code
              </a>
            )
          )}
        </div>
      </header>
      <main id="main" className="main">
        {wallet && account ? (
          <Session key={account.address} account={account} chain={CHAIN} walletName={wallet.name} />
        ) : (
          <Landing
            wallets={wallets}
            chain={CHAIN}
            onConnected={(w: UiWallet, a: UiWalletAccount) => setChosen({ wallet: w.name, account: a.address })}
          />
        )}
      </main>
      <footer className="foot">
        <div className="foot-inner">
          <p>
            Leftover is open source and runs in your browser. It never holds your keys or your SOL.
            {SOURCE_URL && (
              <>
                {' '}
                <a href={SOURCE_URL}>Read the code before you sign</a>.
              </>
            )}
          </p>
        </div>
      </footer>
    </>
  );
}

function Connected({ wallet, account, onDone }: { wallet: UiWallet; account: UiWalletAccount; onDone: () => void }) {
  const [disconnecting, disconnect] = useDisconnect(wallet);
  return (
    <div className="who">
      <span className="who-account">
        <img src={wallet.icon} alt="" width={20} height={20} />
        <span className="address" title={account.address}>
          {short(account.address)}
        </span>
      </span>
      <button
        type="button"
        className="button quiet small"
        disabled={disconnecting}
        onClick={async () => {
          try {
            await disconnect();
          } finally {
            onDone();
          }
        }}
      >
        Disconnect
      </button>
    </div>
  );
}
