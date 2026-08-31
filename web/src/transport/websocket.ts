/*
 * Open-Source-KVM -- browser console
 *
 * WebSocket transport carrying the Barrier binary protocol.
 *
 * The server side of this is src/lib/net/WebSocketSocket.cpp: it unwraps our
 * binary frames straight into the byte stream the rest of the C++ core reads,
 * so what travels inside the frames is exactly the wire format a native client
 * would send over TCP.
 */

import { MAX_PACKET_PAYLOAD, PacketAssembler, ProtocolError } from '../protocol/codec.js';

export type TransportState = 'connecting' | 'open' | 'closing' | 'closed';

export interface TransportEvents {
  /** A complete Barrier packet payload, with the length prefix stripped. */
  packet(payload: Uint8Array): void;
  state(state: TransportState, detail?: string): void;
  error(error: Error): void;
}

export interface WebSocketTransportOptions {
  /** Host and port of the server's --ws-listen endpoint, e.g. "192.168.1.5:24801". */
  address: string;
  /** Use wss:// rather than ws://. */
  secure?: boolean;
  /** Token printed by the server at startup, if it requires one. */
  token?: string;
  /** Injected in tests; defaults to the platform WebSocket. */
  factory?: (url: string, protocols?: string[]) => WebSocket;
}

/**
 * Builds the connect URL.
 *
 * The token travels as a query parameter because the browser WebSocket API
 * cannot set request headers. That does mean it can appear in the server's
 * logs, which is why the server also accepts it as a subprotocol; we prefer the
 * query form because Safari's subprotocol handling is the fussier of the two.
 */
export function buildUrl(options: WebSocketTransportOptions): string {
  const scheme = options.secure ? 'wss' : 'ws';
  const address = options.address.trim();
  if (address === '') throw new Error('a server address is required');

  const url = new URL(`${scheme}://${address}/`);
  if (options.token) url.searchParams.set('token', options.token);
  return url.toString();
}

export class WebSocketTransport {
  private socket: WebSocket | null = null;
  private readonly assembler = new PacketAssembler(MAX_PACKET_PAYLOAD);
  private readonly listeners: Partial<TransportEvents> = {};
  private currentState: TransportState = 'closed';

  constructor(private readonly options: WebSocketTransportOptions) {}

  on<K extends keyof TransportEvents>(event: K, handler: TransportEvents[K]): this {
    this.listeners[event] = handler;
    return this;
  }

  get state(): TransportState {
    return this.currentState;
  }

  private setState(state: TransportState, detail?: string): void {
    this.currentState = state;
    this.listeners.state?.(state, detail);
  }

  private emitError(error: Error): void {
    if (this.listeners.error) {
      this.listeners.error(error);
    } else {
      console.error(error);
    }
  }

  connect(): void {
    if (this.socket) throw new Error('transport is already connected');

    const url = buildUrl(this.options);
    const create = this.options.factory ?? ((u: string) => new WebSocket(u));

    this.setState('connecting');
    const socket = create(url);
    // Without this the browser hands us Blobs and every read becomes async.
    socket.binaryType = 'arraybuffer';
    this.socket = socket;

    socket.onopen = () => this.setState('open');

    socket.onmessage = (event: MessageEvent) => {
      if (!(event.data instanceof ArrayBuffer)) {
        // The server only ever sends binary frames; a text frame means we are
        // talking to something that is not a Barrier endpoint.
        this.emitError(new ProtocolError('server sent a non-binary frame'));
        this.close(1003, 'binary frames only');
        return;
      }
      try {
        for (const payload of this.assembler.push(new Uint8Array(event.data))) {
          this.listeners.packet?.(payload);
        }
      } catch (error) {
        this.emitError(error instanceof Error ? error : new Error(String(error)));
        this.close(1002, 'protocol error');
      }
    };

    socket.onerror = () => {
      // The browser deliberately withholds the reason for a WebSocket failure,
      // so there is nothing more specific to report here than that it failed.
      this.emitError(new Error(`connection to ${url} failed`));
    };

    socket.onclose = (event: CloseEvent) => {
      this.socket = null;
      this.assembler.reset();
      this.setState('closed', event.reason || `closed with code ${event.code}`);
    };
  }

  /** Sends an already-framed packet (see encodePacket in protocol/messages). */
  send(packet: Uint8Array): void {
    const socket = this.socket;
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      throw new Error('cannot send: the transport is not open');
    }
    socket.send(packet);
  }

  close(code = 1000, reason = 'client closing'): void {
    const socket = this.socket;
    if (!socket) return;
    this.setState('closing', reason);
    // A socket still in CONNECTING cannot be closed with a code and reason.
    if (socket.readyState === WebSocket.CONNECTING) {
      socket.close();
    } else {
      socket.close(code, reason);
    }
  }

  /** Bytes buffered by the browser and not yet handed to the network. */
  get bufferedAmount(): number {
    return this.socket?.bufferedAmount ?? 0;
  }
}
