/*
 * Open-Source-KVM -- browser console
 *
 * Working out what to put in the connect form before the user types anything.
 * Kept apart from app.ts so the rules can be tested without a DOM.
 */

/** Details the console can be told about in a link or remembered from before. */
export type ConnectionHint = {
  address?: string;
  screenName?: string;
  secure?: boolean;
  token?: string;
};

/** Default port of the server's `--ws-listen` endpoint. */
export const DEFAULT_WS_PORT = 24801;

/**
 * Connection details handed over in the page's query string.
 *
 * The server prints an address and a token; being able to put them in a link
 * means neither has to be retyped. The token is removed from the address bar
 * as soon as it is read -- it is a bearer secret for a machine's keyboard, and
 * a URL carrying one would otherwise sit in history and in any bookmark.
 */
export function readQueryConnection(search = location.search): ConnectionHint {
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(search);
  } catch {
    return {};
  }

  const result: ConnectionHint = {};
  const address = params.get('address') ?? params.get('server');
  const screenName = params.get('name') ?? params.get('screen');
  const token = params.get('token');

  if (address !== null && address.trim() !== '') result.address = address.trim();
  if (screenName !== null && screenName.trim() !== '') result.screenName = screenName.trim();
  if (token !== null && token !== '') result.token = token;

  if (token !== null) {
    try {
      params.delete('token');
      const query = params.toString();
      history.replaceState(null, '', location.pathname + (query === '' ? '' : `?${query}`));
    } catch {
      // Not worth failing the page over; the field is still prefilled.
    }
  }

  return result;
}

/**
 * Whether a hostname belongs to a machine on the local network.
 *
 * Used only to decide whether guessing an address is helpful. Suggesting the
 * host a page came from is right when the console is served from the machine
 * running the server, and wrong when it is served from the public internet --
 * so the guess is limited to the ranges where it can only be the former.
 */
export function isLocalHostname(hostname: string): boolean {
  if (hostname === 'localhost' || hostname.endsWith('.local')) return true;
  if (hostname === '::1' || hostname === '[::1]') return true;

  const octets = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(hostname);
  if (octets === null) return false;

  const parts = octets.slice(1).map(Number);
  const [a, b] = parts;
  if (a === undefined || b === undefined) return false;
  if (parts.some((part) => part > 255)) return false;

  if (a === 127) return true;
  if (a === 10) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  return false;
}

/**
 * An address to start from when nothing else is known.
 *
 * Serving the console from the machine running the server is the common case,
 * and there the page's own host is the answer -- on the WebSocket port, not
 * the port the page was served from.
 */
export function suggestedAddress(hostname = location.hostname): string {
  try {
    if (!isLocalHostname(hostname)) return '';
    return `${hostname}:${DEFAULT_WS_PORT}`;
  } catch {
    return '';
  }
}
