import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { scenario } from './ui/dev/mock.ts';
import { registerMockWallet } from './ui/dev/wallet.ts';
import './ui/styles.css';

// Only with ?mock: otherwise the live core would send its unsigned bytes to mainnet.
if (import.meta.env.DEV && scenario) registerMockWallet();

// Android browsers reach wallet apps through the Mobile Wallet Adapter. Loaded only there, so other platforms skip its code.
if (/android/i.test(navigator.userAgent)) {
  import('@solana-mobile/wallet-standard-mobile')
    .then(({ registerMwa }) =>
      registerMwa({
        appIdentity: { name: 'Leftover', uri: location.origin, icon: 'apple-touch-icon.png' },
        chains: ['solana:mainnet'],
      }),
    )
    .catch((error) => console.warn('Mobile Wallet Adapter unavailable', error));
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
