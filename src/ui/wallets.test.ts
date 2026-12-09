import { describe, expect, it } from 'vitest';
import { isMobile, openIn } from './wallets.ts';

describe('openIn', () => {
  it('encodes the page and the referrer in each browse link', () => {
    const [phantom, solflare] = openIn('https://leftover.example/?a=1&b=2#x', 'https://leftover.example');
    expect(phantom.url).toBe(
      'https://phantom.com/ul/browse/https%3A%2F%2Fleftover.example%2F%3Fa%3D1%26b%3D2%23x?ref=https%3A%2F%2Fleftover.example',
    );
    expect(solflare.url).toBe(
      'https://solflare.com/ul/v1/browse/https%3A%2F%2Fleftover.example%2F%3Fa%3D1%26b%3D2%23x?ref=https%3A%2F%2Fleftover.example',
    );
  });
});

describe('isMobile', () => {
  it('tells phones and iPads from desktops', () => {
    expect(isMobile('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36', 5)).toBe(true);
    expect(isMobile('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148', 5)).toBe(true);
    expect(isMobile('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.1 Safari/605.1.15', 5)).toBe(true);
    expect(isMobile('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.1 Safari/605.1.15', 0)).toBe(false);
    expect(isMobile('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131 Safari/537.36', 0)).toBe(false);
  });
});
