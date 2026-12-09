// Development-only Wallet Standard wallet, registered with ?mock=<scenario>. It lets the real connect and
// sign code paths run in a browser with no extension. It signs nothing: it hands the bytes back unchanged.
import { scenario } from './mock.ts';

export const MOCK_WALLET_NAME = 'Test wallet (mock)';

const CHAIN = 'solana:mainnet';
const ICON = 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAzMiAzMiI+PHJlY3Qgd2lkdGg9IjMyIiBoZWlnaHQ9IjMyIiByeD0iOCIgZmlsbD0iIzViNjQ3MCIvPjxwYXRoIGQ9Ik05IDEyaDE0djEwSDl6IiBmaWxsPSIjZmZmIi8+PC9zdmc+';

type Listener = (properties: { accounts: unknown[] }) => void;

function createWallet() {
  const listeners = new Set<Listener>();
  const account = {
    address: '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU',
    publicKey: new Uint8Array(32).fill(7),
    chains: [CHAIN],
    features: ['solana:signTransaction'],
  } as const;
  const wallet = {
    version: '1.0.0',
    name: MOCK_WALLET_NAME,
    icon: ICON,
    chains: [CHAIN],
    accounts: [] as (typeof account)[],
    features: {
      'standard:connect': {
        version: '1.0.0',
        async connect() {
          await new Promise((resolve) => setTimeout(resolve, 500));
          if (scenario === 'reject-connect') throw new Error('User rejected the request.');
          wallet.accounts = [account];
          listeners.forEach((listener) => listener({ accounts: wallet.accounts }));
          return { accounts: wallet.accounts };
        },
      },
      'standard:disconnect': {
        version: '1.0.0',
        async disconnect() {
          wallet.accounts = [];
          listeners.forEach((listener) => listener({ accounts: wallet.accounts }));
        },
      },
      'standard:events': {
        version: '1.0.0',
        on(_event: 'change', listener: Listener) {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
      },
      'solana:signTransaction': {
        version: '1.0.0',
        supportedTransactionVersions: ['legacy', 0],
        async signTransaction(...inputs: { transaction: Uint8Array }[]) {
          await new Promise((resolve) => setTimeout(resolve, 1200));
          if (scenario === 'reject-sign') throw new Error('User rejected the request.');
          return inputs.map(({ transaction }) => ({ signedTransaction: transaction }));
        },
      },
    },
  };
  return wallet;
}

/** The Wallet Standard registration handshake, as a wallet extension performs it. */
export function registerMockWallet() {
  if (!scenario || scenario === 'nowallet') return;
  const wallet = createWallet();
  const callback = ({ register }: { register: (w: unknown) => void }) => register(wallet);
  window.dispatchEvent(new CustomEvent('wallet-standard:register-wallet', { detail: callback }));
  window.addEventListener('wallet-standard:app-ready', (event) => callback((event as CustomEvent).detail));
}
