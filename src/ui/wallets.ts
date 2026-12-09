const enc = encodeURIComponent;

/** Wallets that can open a page in their in-app browser, by each one's documented universal "browse" link. */
export const openIn = (href: string, origin: string) => [
  { name: 'Phantom', url: `https://phantom.com/ul/browse/${enc(href)}?ref=${enc(origin)}` },
  { name: 'Solflare', url: `https://solflare.com/ul/v1/browse/${enc(href)}?ref=${enc(origin)}` },
];

/** Official download pages. */
export const INSTALL = [
  { name: 'Phantom', url: 'https://phantom.com/download' },
  { name: 'Solflare', url: 'https://solflare.com/download/' },
  { name: 'Backpack', url: 'https://backpack.app/downloads' },
];

/** The name the official Mobile Wallet Adapter package registers under; it is not a wallet in this browser. */
export const MWA_NAME = 'Mobile Wallet Adapter';

/** Phones and tablets, including iPadOS, which reports a desktop Mac user agent. */
export const isMobile = (userAgent: string, touchPoints: number) =>
  /Android|iPhone|iPad|iPod/i.test(userAgent) || (/Macintosh/.test(userAgent) && touchPoints > 1);
