/*
 * The connect form is the first thing anyone sees, so what it starts with
 * matters. These are the rules that fill it in before the user types.
 */

import { describe, expect, it } from 'vitest';

import {
  DEFAULT_WS_PORT,
  isLocalHostname,
  readQueryConnection,
  suggestedAddress,
} from '../src/ui/connectionHints.js';

describe('readQueryConnection', () => {
  it('reads an address, screen name and token from a link', () => {
    const hint = readQueryConnection('?address=192.168.1.42:24801&name=desk&token=abc123');
    expect(hint).toEqual({ address: '192.168.1.42:24801', screenName: 'desk', token: 'abc123' });
  });

  it('accepts the alternative spellings', () => {
    const hint = readQueryConnection('?server=10.0.0.5:24801&screen=laptop');
    expect(hint.address).toBe('10.0.0.5:24801');
    expect(hint.screenName).toBe('laptop');
  });

  it('returns nothing for an empty query', () => {
    expect(readQueryConnection('')).toEqual({});
  });

  it('ignores blank values rather than prefilling an empty field', () => {
    expect(readQueryConnection('?address=&name=&token=')).toEqual({});
  });

  it('trims surrounding whitespace a copy-paste leaves behind', () => {
    const hint = readQueryConnection('?address=%20192.168.1.42:24801%20');
    expect(hint.address).toBe('192.168.1.42:24801');
  });

  it('decodes a token containing URL-significant characters', () => {
    // Tokens are generated from a URL-safe alphabet, but --ws-token accepts
    // anything, and a link has to survive whatever the user chose.
    const hint = readQueryConnection(`?token=${encodeURIComponent('a+b=c d&e%f')}`);
    expect(hint.token).toBe('a+b=c d&e%f');
  });
});

describe('isLocalHostname', () => {
  it('accepts loopback and mDNS names', () => {
    for (const host of ['localhost', '127.0.0.1', '127.1.2.3', '::1', 'kvm-desk.local']) {
      expect(isLocalHostname(host), host).toBe(true);
    }
  });

  it('accepts the private IPv4 ranges', () => {
    for (const host of ['10.0.0.5', '192.168.1.42', '172.16.0.1', '172.31.255.254']) {
      expect(isLocalHostname(host), host).toBe(true);
    }
  });

  it('rejects addresses just outside the private ranges', () => {
    // 172.15 and 172.32 bracket the 172.16/12 block; getting this wrong would
    // suggest a public address as if it were the user's own machine.
    for (const host of ['172.15.0.1', '172.32.0.1', '11.0.0.1', '193.168.1.1']) {
      expect(isLocalHostname(host), host).toBe(false);
    }
  });

  it('rejects public hosts, so no address is guessed for a hosted page', () => {
    for (const host of ['claude.ai', 'example.com', '8.8.8.8', '203.0.113.7']) {
      expect(isLocalHostname(host), host).toBe(false);
    }
  });

  it('rejects malformed dotted quads', () => {
    for (const host of ['192.168.1.999', '10.0.0', '10.0.0.1.2', '']) {
      expect(isLocalHostname(host), host).toBe(false);
    }
  });
});

describe('suggestedAddress', () => {
  it('points at the serving host on the WebSocket port', () => {
    // The page is served from one port and the listener is on another, so the
    // page's own port would be the wrong guess.
    expect(suggestedAddress('192.168.1.42')).toBe(`192.168.1.42:${DEFAULT_WS_PORT}`);
  });

  it('suggests nothing when the page came from the public internet', () => {
    expect(suggestedAddress('claude.ai')).toBe('');
  });
});
