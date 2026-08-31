/*
 * Open-Source-KVM -- browser console
 *
 * Wires the markup in index.html to the transport and the session state
 * machine. Everything here is presentation; the protocol lives in
 * src/protocol and knows nothing about the DOM.
 */

import { type BarrierMessage, describeMessage } from '../protocol/messages.js';
import { BarrierSession, type SessionPhase } from '../protocol/session.js';
import { WebSocketTransport, type TransportState } from '../transport/websocket.js';
import { startConfigStudio } from './configStudio.js';
import { byId, el } from './dom.js';
import { readQueryConnection, suggestedAddress } from './connectionHints.js';

/** Keeps the log bounded; a busy session produces thousands of lines an hour. */
const MAX_LOG_LINES = 2000;
const MAX_EVENT_LINES = 50;

const STORAGE_KEY = 'open-source-kvm.connection';

type StoredConnection = {
  address?: string;
  screenName?: string;
  secure?: boolean;
};

/**
 * Reads the last-used connection details.
 *
 * The token is deliberately never stored: it is a bearer secret for a machine's
 * keyboard and mouse, and localStorage is readable by anything else served from
 * this origin.
 */
function loadStored(): StoredConnection {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === null) return {};
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return {};
    return parsed as StoredConnection;
  } catch {
    // A private window, cleared site data, or storage disabled entirely. None
    // of those should stop the console from working.
    return {};
  }
}

function saveStored(value: StoredConnection): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
  } catch {
    // Nothing here is important enough to interrupt the user over.
  }
}

export function start(): void {
  const version = byId<HTMLSpanElement>('version');
  version.textContent = typeof __APP_VERSION__ === 'string' ? `v${__APP_VERSION__}` : '';

  setUpTabs();
  startConfigStudio();

  const form = byId<HTMLFormElement>('connect-form');
  const addressInput = byId<HTMLInputElement>('address');
  const nameInput = byId<HTMLInputElement>('screen-name');
  const tokenInput = byId<HTMLInputElement>('token');
  const secureInput = byId<HTMLInputElement>('secure');
  const connectButton = byId<HTMLButtonElement>('connect');
  const disconnectButton = byId<HTMLButtonElement>('disconnect');
  const statusLine = byId<HTMLParagraphElement>('status');
  const errorLine = byId<HTMLParagraphElement>('error');

  const phaseCell = byId<HTMLElement>('session-phase');
  const screenCell = byId<HTMLElement>('session-screen');
  const cursorCell = byId<HTMLElement>('session-cursor');
  const inCell = byId<HTMLElement>('session-in');
  const outCell = byId<HTMLElement>('session-out');
  const optionsBody = byId<HTMLTableSectionElement>('options-body');
  const eventList = byId<HTMLUListElement>('events');
  const logList = byId<HTMLOListElement>('log');
  const followLog = byId<HTMLInputElement>('follow-log');

  // Precedence: what the link says, then what was used last, then a guess
  // from the page's own host. A link is the most deliberate of the three.
  const stored = loadStored();
  const fromQuery = readQueryConnection();
  addressInput.value = fromQuery.address ?? stored.address ?? suggestedAddress();
  // A name that is not in the server's configuration is refused, so a default
  // that is obviously a placeholder is friendlier than an empty box.
  nameInput.value = fromQuery.screenName ?? stored.screenName ?? 'browser';
  tokenInput.value = fromQuery.token ?? '';
  secureInput.checked = stored.secure ?? false;

  let transport: WebSocketTransport | null = null;
  let session: BarrierSession | null = null;
  let packetsIn = 0;
  let packetsOut = 0;

  function log(direction: 'in' | 'out' | 'error', text: string): void {
    const line = el('li', text, { 'data-direction': direction });
    logList.append(line);
    while (logList.childElementCount > MAX_LOG_LINES) {
      logList.firstElementChild?.remove();
    }
    if (followLog.checked) {
      line.scrollIntoView({ block: 'nearest' });
    }
  }

  function showError(message: string): void {
    errorLine.textContent = message;
    errorLine.hidden = false;
    log('error', message);
  }

  function clearError(): void {
    errorLine.hidden = true;
    errorLine.textContent = '';
  }

  function setStatus(text: string, state: string): void {
    statusLine.textContent = text;
    statusLine.dataset['state'] = state;
  }

  function currentScreenInfo() {
    // The browser has no cursor position of its own to report until the server
    // sends one, so the centre of the viewport is the honest starting guess.
    const width = Math.max(1, Math.min(window.innerWidth, 32767));
    const height = Math.max(1, Math.min(window.innerHeight, 32767));
    return {
      x: 0,
      y: 0,
      width,
      height,
      warpSize: 0,
      mouseX: Math.floor(width / 2),
      mouseY: Math.floor(height / 2),
    };
  }

  function renderOptions(options: ReadonlyArray<{ name: string; value: number }>): void {
    if (options.length === 0) {
      optionsBody.replaceChildren(
        el('tr', undefined, { class: 'placeholder' }),
      );
      const cell = el('td', 'None received yet.', { colspan: '2' });
      optionsBody.firstElementChild?.append(cell);
      return;
    }
    optionsBody.replaceChildren(
      ...options.map((option) => {
        const row = el('tr');
        row.append(el('td', option.name), el('td', String(option.value)));
        return row;
      }),
    );
  }

  function recordEvent(message: BarrierMessage): void {
    const first = eventList.firstElementChild;
    if (first?.classList.contains('placeholder')) first.remove();

    eventList.prepend(el('li', describeMessage(message)));
    while (eventList.childElementCount > MAX_EVENT_LINES) {
      eventList.lastElementChild?.remove();
    }

    if (message.type === 'mouseMove') {
      cursorCell.textContent = `${message.x}, ${message.y}`;
    }
  }

  function setConnected(connected: boolean): void {
    connectButton.disabled = connected;
    disconnectButton.disabled = !connected;
    addressInput.disabled = connected;
    nameInput.disabled = connected;
    tokenInput.disabled = connected;
    secureInput.disabled = connected;
  }

  function teardown(): void {
    transport = null;
    session = null;
    setConnected(false);
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    clearError();

    const address = addressInput.value.trim();
    const screenName = nameInput.value.trim();
    if (address === '' || screenName === '') {
      showError('A server address and a screen name are both required.');
      return;
    }

    saveStored({ address, screenName, secure: secureInput.checked });

    packetsIn = 0;
    packetsOut = 0;
    inCell.textContent = '0';
    outCell.textContent = '0';
    screenCell.textContent = '—';
    cursorCell.textContent = '—';
    renderOptions([]);

    const token = tokenInput.value.trim();
    let created: WebSocketTransport;
    try {
      created = new WebSocketTransport({
        address,
        secure: secureInput.checked,
        ...(token === '' ? {} : { token }),
      });
    } catch (error) {
      showError((error as Error).message);
      return;
    }
    transport = created;

    const created_session = new BarrierSession(
      { screenName },
      {
        send: (packet) => {
          created.send(packet);
          packetsOut += 1;
          outCell.textContent = String(packetsOut);
        },
        screenInfo: currentScreenInfo,
        phase: (phase: SessionPhase, detail?: string) => {
          phaseCell.textContent = phase;
          setStatus(detail === undefined ? phase : `${phase} — ${detail}`, phase);
          if (phase === 'connected' || phase === 'active') {
            const info = currentScreenInfo();
            screenCell.textContent = `${info.width}×${info.height}`;
          }
        },
        trace: (direction, text) => log(direction, text),
        input: recordEvent,
        options: (options) => renderOptions(options),
        fatal: (reason) => {
          showError(reason);
          created.close(1000, 'session failed');
        },
      },
    );
    session = created_session;

    created
      .on('state', (state: TransportState, detail?: string) => {
        if (state === 'open') {
          setStatus('Connected, waiting for the server greeting.', 'open');
          setConnected(true);
          created_session.start();
        } else if (state === 'closed') {
          setStatus(detail === undefined ? 'Disconnected.' : `Disconnected — ${detail}`, 'closed');
          teardown();
        } else if (state === 'connecting') {
          setStatus(`Connecting to ${address}…`, 'connecting');
        }
      })
      .on('packet', (payload) => {
        packetsIn += 1;
        inCell.textContent = String(packetsIn);
        created_session.handlePacket(payload);
      })
      .on('error', (error: Error) => showError(error.message));

    try {
      created.connect();
    } catch (error) {
      showError((error as Error).message);
      teardown();
    }
  });

  disconnectButton.addEventListener('click', () => {
    session?.disconnect();
    transport?.close(1000, 'closed by the operator');
    teardown();
  });

  byId<HTMLButtonElement>('clear-log').addEventListener('click', () => {
    logList.replaceChildren();
  });

  // A resized window changes the screen this browser advertises, and the server
  // lays out screens from that geometry, so tell it rather than silently
  // drifting out of sync.
  let resizeTimer: ReturnType<typeof setTimeout> | undefined;
  window.addEventListener('resize', () => {
    if (session === null) return;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      const phase = session?.currentPhase;
      if (phase === 'connected' || phase === 'active') {
        session?.sendScreenInfo();
        const info = currentScreenInfo();
        screenCell.textContent = `${info.width}×${info.height}`;
      }
    }, 250);
  });
}

function setUpTabs(): void {
  const tabs = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="tab"]'));

  function select(target: HTMLButtonElement): void {
    for (const tab of tabs) {
      const selected = tab === target;
      tab.setAttribute('aria-selected', String(selected));
      const panelId = tab.getAttribute('aria-controls');
      if (panelId === null) continue;
      const panel = document.getElementById(panelId);
      if (panel !== null) panel.hidden = !selected;
    }
  }

  for (const [index, tab] of tabs.entries()) {
    tab.addEventListener('click', () => select(tab));
    tab.addEventListener('keydown', (event: KeyboardEvent) => {
      // Arrow-key navigation between tabs, as the WAI-ARIA tabs pattern expects.
      const delta = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
      if (delta === 0) return;
      event.preventDefault();
      const next = tabs[(index + delta + tabs.length) % tabs.length];
      if (next !== undefined) {
        next.focus();
        select(next);
      }
    });
  }
}
