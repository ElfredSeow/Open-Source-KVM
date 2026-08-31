/*
 * Open-Source-KVM -- browser console
 *
 * Barrier client session: the browser acting as a screen on someone's layout.
 *
 * The state machine mirrors src/lib/client/Client.cpp and
 * src/lib/client/ServerProxy.cpp:
 *
 *   1. The server speaks first with Hello. We check the version and reply with
 *      HelloBack carrying our screen name, which must match a screen in the
 *      server's configuration or the server answers EUNK.
 *   2. The server asks for our geometry with QINF; we answer DINF and it
 *      acknowledges with CIAK.
 *   3. DSOP ends the handshake. From that point input messages flow.
 *   4. CALV must be echoed, or the server concludes we are dead and drops us.
 */

import {
  type BarrierMessage,
  type ScreenInfo,
  PROTOCOL_MAJOR_VERSION,
  PROTOCOL_MINOR_VERSION,
  decodeMessage,
  describeMessage,
  enc,
  optionName,
} from './messages.js';

export type SessionPhase =
  | 'idle'
  | 'awaiting-hello'
  | 'handshaking'
  | 'connected'
  | 'active'
  | 'disconnected';

export interface SessionCallbacks {
  /** Bytes to put on the wire. Already framed. */
  send(packet: Uint8Array): void;
  /** Current geometry and pointer position of the browser "screen". */
  screenInfo(): ScreenInfo;
  /** Phase transitions, for the UI. */
  phase?(phase: SessionPhase, detail?: string): void;
  /** Every decoded message, for the log panel. */
  trace?(direction: 'in' | 'out', text: string): void;
  /** Input the server delivered while the cursor is on this screen. */
  input?(message: BarrierMessage): void;
  /** Server pushed clipboard contents. */
  clipboard?(id: number, data: Uint8Array): void;
  /** Options the server set, already named. */
  options?(options: Array<{ name: string; code: number; value: number }>): void;
  /** Fatal condition; the caller should close the transport. */
  fatal?(reason: string): void;
}

export interface SessionOptions {
  /**
   * Screen name announced in HelloBack.
   *
   * The server matches this against its configuration, so it is not cosmetic:
   * a name absent from the config gets EUNK and the connection is refused.
   */
  screenName: string;
}

export class BarrierSession {
  private phase: SessionPhase = 'idle';
  /** Sequence number from the most recent CINN, echoed on clipboard grabs. */
  private enterSequence = 0;
  private lastError = '';

  constructor(
    private readonly options: SessionOptions,
    private readonly callbacks: SessionCallbacks,
  ) {}

  get currentPhase(): SessionPhase {
    return this.phase;
  }

  get error(): string {
    return this.lastError;
  }

  /** Call once the transport reports it is open. */
  start(): void {
    this.setPhase('awaiting-hello');
  }

  private setPhase(phase: SessionPhase, detail?: string): void {
    this.phase = phase;
    this.callbacks.phase?.(phase, detail);
  }

  private send(packet: Uint8Array, description: string): void {
    this.callbacks.send(packet);
    this.callbacks.trace?.('out', description);
  }

  private fail(reason: string): void {
    this.lastError = reason;
    this.setPhase('disconnected', reason);
    this.callbacks.fatal?.(reason);
  }

  /** Feeds one packet payload from the transport. */
  handlePacket(payload: Uint8Array): void {
    let message: BarrierMessage;
    try {
      message = decodeMessage(payload);
    } catch (error) {
      this.fail(`could not decode a packet from the server: ${(error as Error).message}`);
      return;
    }

    this.callbacks.trace?.('in', describeMessage(message));
    this.handleMessage(message);
  }

  private handleMessage(message: BarrierMessage): void {
    switch (message.type) {
      case 'hello': {
        if (this.phase !== 'awaiting-hello') {
          this.fail('server sent a second greeting');
          return;
        }
        // Client.cpp:698 refuses a server older than itself. We mirror that
        // rather than trying to negotiate down, because the older server would
        // then send message shapes we would have to special-case everywhere.
        if (
          message.major < PROTOCOL_MAJOR_VERSION ||
          (message.major === PROTOCOL_MAJOR_VERSION && message.minor < PROTOCOL_MINOR_VERSION)
        ) {
          this.fail(
            `server speaks protocol ${message.major}.${message.minor}, which is older than ` +
              `${PROTOCOL_MAJOR_VERSION}.${PROTOCOL_MINOR_VERSION}; upgrade the server`,
          );
          return;
        }
        this.send(enc.helloBack(this.options.screenName), `helloBack as "${this.options.screenName}"`);
        this.setPhase('handshaking');
        return;
      }

      case 'queryInfo':
        this.sendScreenInfo();
        return;

      case 'infoAck':
        // Geometry accepted; nothing to do but note it.
        return;

      case 'setOptions': {
        this.callbacks.options?.(
          message.options.map((o) => ({ name: optionName(o.code), code: o.code, value: o.value })),
        );
        // DSOP is what ends the handshake (ServerProxy.cpp).
        if (this.phase === 'handshaking') {
          this.setPhase('connected');
        }
        return;
      }

      case 'resetOptions':
        this.callbacks.options?.([]);
        return;

      case 'keepAlive':
        // Echo or the server declares us dead.
        this.send(enc.keepAlive(), 'keepAlive');
        return;

      case 'noop':
        return;

      case 'enter':
        this.enterSequence = message.sequence;
        this.setPhase('active');
        this.callbacks.input?.(message);
        return;

      case 'leave':
        this.setPhase('connected');
        this.callbacks.input?.(message);
        return;

      case 'keyDown':
      case 'keyUp':
      case 'keyRepeat':
      case 'mouseDown':
      case 'mouseUp':
      case 'mouseMove':
      case 'mouseRelMove':
      case 'mouseWheel':
        this.callbacks.input?.(message);
        return;

      case 'clipboardData':
        this.callbacks.clipboard?.(message.id, message.data);
        return;

      case 'grabClipboard':
        // Another screen took ownership; ours is stale until it sends data.
        return;

      case 'screenSaver':
        return;

      case 'close':
        this.setPhase('disconnected', 'server closed the connection');
        return;

      case 'incompatible':
        this.fail(`server reported an incompatible version: ${message.major}.${message.minor}`);
        return;

      case 'busy':
        this.fail(`the screen name "${this.options.screenName}" is already in use on this server`);
        return;

      case 'unknown':
        this.fail(
          `the server does not have a screen called "${this.options.screenName}" in its ` +
            `configuration; add it to the screens section`,
        );
        return;

      case 'bad':
        this.fail('the server reported a protocol violation and closed the connection');
        return;

      case 'unrecognised':
        // Forward compatibility: an unknown code is not fatal, it just means
        // the server knows something we do not.
        return;

      default:
        return;
    }
  }

  /** Sends current geometry; also call this when the window is resized. */
  sendScreenInfo(): void {
    const info = this.callbacks.screenInfo();
    this.send(enc.screenInfo(info), `screenInfo ${info.width}x${info.height}`);
  }

  /** Announces that this screen took ownership of a clipboard. */
  grabClipboard(id: number): void {
    this.send(enc.grabClipboard(id, this.enterSequence), `grabClipboard ${id}`);
  }

  /** Sends clipboard contents the server asked for. */
  sendClipboard(id: number, mark: number, data: Uint8Array): void {
    this.send(enc.clipboardData(id, this.enterSequence, mark, data), `clipboardData ${id}`);
  }

  /** Politely ends the session. */
  disconnect(): void {
    if (this.phase === 'disconnected' || this.phase === 'idle') return;
    this.send(enc.close(), 'close');
    this.setPhase('disconnected', 'closed by the operator');
  }
}
