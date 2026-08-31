/*
 * Open-Source-KVM -- browser console
 *
 * Message definitions for the Barrier wire protocol.
 *
 * Every format string below is copied verbatim from
 * src/lib/barrier/protocol_types.cpp, and every field comment is derived from
 * the documentation in src/lib/barrier/protocol_types.h. If the C++ table
 * changes, this file must change with it -- test/protocol.test.ts pins the
 * formats so a drift is caught rather than shipped.
 */

import { ByteReader, decode, encode, encodeUtf8, framePacket, ProtocolError } from './codec.js';

/* -------------------------------------------------------------------------- */
/* Version                                                                     */
/* -------------------------------------------------------------------------- */

/** src/lib/barrier/protocol_types.h:35 */
export const PROTOCOL_MAJOR_VERSION = 1;
/** src/lib/barrier/protocol_types.h:36 */
export const PROTOCOL_MINOR_VERSION = 6;

/* -------------------------------------------------------------------------- */
/* Format strings                                                              */
/* -------------------------------------------------------------------------- */

export const FORMATS = {
  hello: 'Barrier%2i%2i',
  helloBack: 'Barrier%2i%2i%s',

  cNoop: 'CNOP',
  cClose: 'CBYE',
  cEnter: 'CINN%2i%2i%4i%2i',
  cLeave: 'COUT',
  cClipboard: 'CCLP%1i%4i',
  cScreenSaver: 'CSEC%1i',
  cResetOptions: 'CROP',
  cInfoAck: 'CIAK',
  cKeepAlive: 'CALV',

  dKeyDown: 'DKDN%2i%2i%2i',
  dKeyDown1_0: 'DKDN%2i%2i',
  dKeyRepeat: 'DKRP%2i%2i%2i%2i',
  dKeyRepeat1_0: 'DKRP%2i%2i%2i',
  dKeyUp: 'DKUP%2i%2i%2i',
  dKeyUp1_0: 'DKUP%2i%2i',
  dMouseDown: 'DMDN%1i',
  dMouseUp: 'DMUP%1i',
  dMouseMove: 'DMMV%2i%2i',
  dMouseRelMove: 'DMRM%2i%2i',
  dMouseWheel: 'DMWM%2i%2i',
  dMouseWheel1_0: 'DMWM%2i',
  dClipboard: 'DCLP%1i%4i%1i%s',
  dInfo: 'DINF%2i%2i%2i%2i%2i%2i%2i',
  dSetOptions: 'DSOP%4I',
  dFileTransfer: 'DFTR%1i%s',
  dDragInfo: 'DDRG%2i%s',

  qInfo: 'QINF',

  eIncompatible: 'EICV%2i%2i',
  eBusy: 'EBSY',
  eUnknown: 'EUNK',
  eBad: 'EBAD',
} as const;

/** The 7-byte greeting literal that opens a connection, before any 4-char code. */
export const HELLO_MAGIC = 'Barrier';

/* -------------------------------------------------------------------------- */
/* Options (src/lib/barrier/option_types.h)                                    */
/* -------------------------------------------------------------------------- */

/** Packs a 4-character code into a UInt32, matching the OPTION_CODE macro. */
export function optionCode(code: string): number {
  if (code.length !== 4) throw new ProtocolError(`option code must be 4 characters: ${code}`);
  return (
    ((code.charCodeAt(0) << 24) |
      (code.charCodeAt(1) << 16) |
      (code.charCodeAt(2) << 8) |
      code.charCodeAt(3)) >>>
    0
  );
}

export const OPTIONS = {
  halfDuplexCapsLock: optionCode('HDCL'),
  halfDuplexNumLock: optionCode('HDNL'),
  halfDuplexScrollLock: optionCode('HDSL'),
  modifierMapForShift: optionCode('MMFS'),
  modifierMapForControl: optionCode('MMFC'),
  modifierMapForAlt: optionCode('MMFA'),
  modifierMapForAltGr: optionCode('MMFG'),
  modifierMapForMeta: optionCode('MMFM'),
  modifierMapForSuper: optionCode('MMFR'),
  heartbeat: optionCode('HART'),
  screenSwitchCorners: optionCode('SSCM'),
  screenSwitchCornerSize: optionCode('SSCS'),
  screenSwitchDelay: optionCode('SSWT'),
  screenSwitchTwoTap: optionCode('SSTT'),
  screenSwitchNeedsShift: optionCode('SSNS'),
  screenSwitchNeedsControl: optionCode('SSNC'),
  screenSwitchNeedsAlt: optionCode('SSNA'),
  screenSaverSync: optionCode('SSVR'),
  xTestXineramaUnaware: optionCode('XTXU'),
  screenPreserveFocus: optionCode('SFOC'),
  relativeMouseMoves: optionCode('MDLT'),
  win32KeepForeground: optionCode('_KFW'),
  clipboardSharing: optionCode('CLPS'),
} as const;

const OPTION_NAME_BY_CODE = new Map<number, string>(
  Object.entries(OPTIONS).map(([name, code]) => [code, name]),
);

export function optionName(code: number): string {
  return OPTION_NAME_BY_CODE.get(code) ?? unpackCode(code);
}

/** Renders a packed 4-character code back to text, for logs. */
export function unpackCode(code: number): string {
  const c = code >>> 0;
  return String.fromCharCode((c >>> 24) & 0xff, (c >>> 16) & 0xff, (c >>> 8) & 0xff, c & 0xff);
}

/* -------------------------------------------------------------------------- */
/* Clipboard identifiers (src/lib/barrier/IClipboard.h)                        */
/* -------------------------------------------------------------------------- */

export const CLIPBOARD_ID = {
  clipboard: 0,
  selection: 1,
} as const;

/** Chunk markers shared by clipboard and file transfer (Chunk.h / FileChunk.h). */
export const CHUNK_MARK = {
  /** The payload is the total size of the transfer, as decimal text. */
  start: 1,
  /** The payload is a slice of the data. */
  data: 2,
  /** End of transfer; the payload is empty. */
  end: 3,
} as const;

/* -------------------------------------------------------------------------- */
/* Decoded message shapes                                                      */
/* -------------------------------------------------------------------------- */

export type ScreenInfo = {
  x: number;
  y: number;
  width: number;
  height: number;
  /** Obsolete warp-zone size; the C++ core still transmits it, always as 0. */
  warpSize: number;
  mouseX: number;
  mouseY: number;
};

export type BarrierMessage =
  | { type: 'hello'; major: number; minor: number }
  | { type: 'helloBack'; major: number; minor: number; name: string }
  | { type: 'noop' }
  | { type: 'close' }
  | { type: 'enter'; x: number; y: number; sequence: number; modifiers: number }
  | { type: 'leave' }
  | { type: 'grabClipboard'; id: number; sequence: number }
  | { type: 'screenSaver'; started: boolean }
  | { type: 'resetOptions' }
  | { type: 'infoAck' }
  | { type: 'keepAlive' }
  | { type: 'keyDown'; key: number; modifiers: number; button: number }
  | { type: 'keyRepeat'; key: number; modifiers: number; count: number; button: number }
  | { type: 'keyUp'; key: number; modifiers: number; button: number }
  | { type: 'mouseDown'; button: number }
  | { type: 'mouseUp'; button: number }
  | { type: 'mouseMove'; x: number; y: number }
  | { type: 'mouseRelMove'; dx: number; dy: number }
  | { type: 'mouseWheel'; dx: number; dy: number }
  | { type: 'clipboardData'; id: number; sequence: number; mark: number; data: Uint8Array }
  | { type: 'screenInfo'; info: ScreenInfo }
  | { type: 'setOptions'; options: Array<{ code: number; value: number }> }
  | { type: 'fileTransfer'; mark: number; data: Uint8Array }
  | { type: 'dragInfo'; count: number; data: string }
  | { type: 'queryInfo' }
  | { type: 'incompatible'; major: number; minor: number }
  | { type: 'busy' }
  | { type: 'unknown' }
  | { type: 'bad' }
  | { type: 'unrecognised'; code: string; payload: Uint8Array };

/* -------------------------------------------------------------------------- */
/* Encoders                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * A framed packet, ready for the transport.
 *
 * Everything here returns framed bytes because a caller has no legitimate use
 * for an unframed payload, and forgetting the frame is a silent desync.
 */
export const enc = {
  hello: (major = PROTOCOL_MAJOR_VERSION, minor = PROTOCOL_MINOR_VERSION): Uint8Array =>
    framePacket(encode(FORMATS.hello, major, minor)),

  helloBack: (name: string, major = PROTOCOL_MAJOR_VERSION, minor = PROTOCOL_MINOR_VERSION): Uint8Array =>
    framePacket(encode(FORMATS.helloBack, major, minor, encodeUtf8(name))),

  noop: (): Uint8Array => framePacket(encode(FORMATS.cNoop)),
  close: (): Uint8Array => framePacket(encode(FORMATS.cClose)),
  leave: (): Uint8Array => framePacket(encode(FORMATS.cLeave)),
  resetOptions: (): Uint8Array => framePacket(encode(FORMATS.cResetOptions)),
  infoAck: (): Uint8Array => framePacket(encode(FORMATS.cInfoAck)),
  keepAlive: (): Uint8Array => framePacket(encode(FORMATS.cKeepAlive)),
  queryInfo: (): Uint8Array => framePacket(encode(FORMATS.qInfo)),

  enter: (x: number, y: number, sequence: number, modifiers: number): Uint8Array =>
    framePacket(encode(FORMATS.cEnter, x, y, sequence, modifiers)),

  grabClipboard: (id: number, sequence: number): Uint8Array =>
    framePacket(encode(FORMATS.cClipboard, id, sequence)),

  screenSaver: (started: boolean): Uint8Array =>
    framePacket(encode(FORMATS.cScreenSaver, started ? 1 : 0)),

  keyDown: (key: number, modifiers: number, button: number): Uint8Array =>
    framePacket(encode(FORMATS.dKeyDown, key, modifiers, button)),

  keyRepeat: (key: number, modifiers: number, count: number, button: number): Uint8Array =>
    framePacket(encode(FORMATS.dKeyRepeat, key, modifiers, count, button)),

  keyUp: (key: number, modifiers: number, button: number): Uint8Array =>
    framePacket(encode(FORMATS.dKeyUp, key, modifiers, button)),

  mouseDown: (button: number): Uint8Array => framePacket(encode(FORMATS.dMouseDown, button)),
  mouseUp: (button: number): Uint8Array => framePacket(encode(FORMATS.dMouseUp, button)),

  mouseMove: (x: number, y: number): Uint8Array =>
    framePacket(encode(FORMATS.dMouseMove, x, y)),

  mouseRelMove: (dx: number, dy: number): Uint8Array =>
    framePacket(encode(FORMATS.dMouseRelMove, dx, dy)),

  mouseWheel: (dx: number, dy: number): Uint8Array =>
    framePacket(encode(FORMATS.dMouseWheel, dx, dy)),

  clipboardData: (id: number, sequence: number, mark: number, data: Uint8Array): Uint8Array =>
    framePacket(encode(FORMATS.dClipboard, id, sequence, mark, data)),

  screenInfo: (info: ScreenInfo): Uint8Array =>
    framePacket(
      encode(
        FORMATS.dInfo,
        info.x,
        info.y,
        info.width,
        info.height,
        info.warpSize,
        info.mouseX,
        info.mouseY,
      ),
    ),

  setOptions: (options: ReadonlyArray<{ code: number; value: number }>): Uint8Array => {
    const flat: number[] = [];
    for (const { code, value } of options) {
      flat.push(code, value);
    }
    return framePacket(encode(FORMATS.dSetOptions, flat));
  },

  fileTransfer: (mark: number, data: Uint8Array): Uint8Array =>
    framePacket(encode(FORMATS.dFileTransfer, mark, data)),

  dragInfo: (count: number, paths: string): Uint8Array =>
    framePacket(encode(FORMATS.dDragInfo, count, encodeUtf8(paths))),

  incompatible: (major: number, minor: number): Uint8Array =>
    framePacket(encode(FORMATS.eIncompatible, major, minor)),

  busy: (): Uint8Array => framePacket(encode(FORMATS.eBusy)),
  unknownClient: (): Uint8Array => framePacket(encode(FORMATS.eUnknown)),
  bad: (): Uint8Array => framePacket(encode(FORMATS.eBad)),
};

/* -------------------------------------------------------------------------- */
/* Decoder                                                                     */
/* -------------------------------------------------------------------------- */

/** Reinterprets a 16-bit unsigned wire field as the signed value it encodes. */
function s16(v: number): number {
  return v >= 0x8000 ? v - 0x10000 : v;
}

/**
 * Parses one packet payload (with the length prefix already stripped).
 *
 * The greeting is special-cased: it is the only message not introduced by a
 * 4-character code, so it is matched on the 7-byte "Barrier" literal first.
 * Everything else dispatches on the leading four bytes.
 */
export function decodeMessage(payload: Uint8Array): BarrierMessage {
  if (payload.length < 4) {
    throw new ProtocolError(`packet payload of ${payload.length} bytes is too short for a message code`);
  }

  const peek = new ByteReader(payload);
  if (peek.peekAscii(HELLO_MAGIC.length) === HELLO_MAGIC) {
    // Hello and HelloBack share the magic; the trailing string tells them
    // apart. 7 magic bytes + two 2-byte versions = 11 bytes for Hello.
    if (payload.length === HELLO_MAGIC.length + 4) {
      const [major, minor] = decode(FORMATS.hello, payload) as [number, number];
      return { type: 'hello', major, minor };
    }
    const [major, minor, name] = decode(FORMATS.helloBack, payload) as [number, number, Uint8Array];
    return { type: 'helloBack', major, minor, name: new TextDecoder().decode(name) };
  }

  const code = peek.peekAscii(4);

  switch (code) {
    case 'CNOP': return { type: 'noop' };
    case 'CBYE': return { type: 'close' };
    case 'COUT': return { type: 'leave' };
    case 'CROP': return { type: 'resetOptions' };
    case 'CIAK': return { type: 'infoAck' };
    case 'CALV': return { type: 'keepAlive' };
    case 'QINF': return { type: 'queryInfo' };
    case 'EBSY': return { type: 'busy' };
    case 'EUNK': return { type: 'unknown' };
    case 'EBAD': return { type: 'bad' };

    case 'CINN': {
      const [x, y, sequence, modifiers] = decode(FORMATS.cEnter, payload) as number[];
      return { type: 'enter', x: s16(x!), y: s16(y!), sequence: sequence!, modifiers: modifiers! };
    }

    case 'CCLP': {
      const [id, sequence] = decode(FORMATS.cClipboard, payload) as number[];
      return { type: 'grabClipboard', id: id!, sequence: sequence! };
    }

    case 'CSEC': {
      const [started] = decode(FORMATS.cScreenSaver, payload) as number[];
      return { type: 'screenSaver', started: started === 1 };
    }

    case 'DKDN': {
      // A 1.0 peer omits the KeyButton field, so the payload length
      // disambiguates: 4 + 3*2 = 10 bytes with it, 4 + 2*2 = 8 without.
      const useLong = payload.length >= 10;
      const f = decode(useLong ? FORMATS.dKeyDown : FORMATS.dKeyDown1_0, payload) as number[];
      return { type: 'keyDown', key: f[0]!, modifiers: f[1]!, button: useLong ? f[2]! : 0 };
    }

    case 'DKRP': {
      const useLong = payload.length >= 12;
      const f = decode(useLong ? FORMATS.dKeyRepeat : FORMATS.dKeyRepeat1_0, payload) as number[];
      return {
        type: 'keyRepeat',
        key: f[0]!,
        modifiers: f[1]!,
        count: f[2]!,
        button: useLong ? f[3]! : 0,
      };
    }

    case 'DKUP': {
      const useLong = payload.length >= 10;
      const f = decode(useLong ? FORMATS.dKeyUp : FORMATS.dKeyUp1_0, payload) as number[];
      return { type: 'keyUp', key: f[0]!, modifiers: f[1]!, button: useLong ? f[2]! : 0 };
    }

    case 'DMDN': {
      const [button] = decode(FORMATS.dMouseDown, payload) as number[];
      return { type: 'mouseDown', button: button! };
    }

    case 'DMUP': {
      const [button] = decode(FORMATS.dMouseUp, payload) as number[];
      return { type: 'mouseUp', button: button! };
    }

    case 'DMMV': {
      const [x, y] = decode(FORMATS.dMouseMove, payload) as number[];
      return { type: 'mouseMove', x: s16(x!), y: s16(y!) };
    }

    case 'DMRM': {
      const [dx, dy] = decode(FORMATS.dMouseRelMove, payload) as number[];
      return { type: 'mouseRelMove', dx: s16(dx!), dy: s16(dy!) };
    }

    case 'DMWM': {
      // 1.0 sends only yDelta; later versions send x then y.
      if (payload.length === 6) {
        const [dy] = decode(FORMATS.dMouseWheel1_0, payload) as number[];
        return { type: 'mouseWheel', dx: 0, dy: s16(dy!) };
      }
      const [dx, dy] = decode(FORMATS.dMouseWheel, payload) as number[];
      return { type: 'mouseWheel', dx: s16(dx!), dy: s16(dy!) };
    }

    case 'DCLP': {
      const f = decode(FORMATS.dClipboard, payload) as [number, number, number, Uint8Array];
      return { type: 'clipboardData', id: f[0], sequence: f[1], mark: f[2], data: f[3] };
    }

    case 'DINF': {
      const f = decode(FORMATS.dInfo, payload) as number[];
      return {
        type: 'screenInfo',
        info: {
          x: s16(f[0]!),
          y: s16(f[1]!),
          width: s16(f[2]!),
          height: s16(f[3]!),
          warpSize: s16(f[4]!),
          mouseX: s16(f[5]!),
          mouseY: s16(f[6]!),
        },
      };
    }

    case 'DSOP': {
      const [flat] = decode(FORMATS.dSetOptions, payload) as [number[]];
      if (flat.length % 2 !== 0) {
        throw new ProtocolError(`DSOP carried an odd number of values (${flat.length})`);
      }
      const options: Array<{ code: number; value: number }> = [];
      for (let i = 0; i < flat.length; i += 2) {
        // Option values are SInt32 in the C++ core even though the list is
        // transmitted as UInt32, so reinterpret here rather than at each use.
        const raw = flat[i + 1]!;
        options.push({ code: flat[i]!, value: raw >= 0x80000000 ? raw - 0x100000000 : raw });
      }
      return { type: 'setOptions', options };
    }

    case 'DFTR': {
      const f = decode(FORMATS.dFileTransfer, payload) as [number, Uint8Array];
      return { type: 'fileTransfer', mark: f[0], data: f[1] };
    }

    case 'DDRG': {
      const f = decode(FORMATS.dDragInfo, payload) as [number, Uint8Array];
      return { type: 'dragInfo', count: f[0], data: new TextDecoder().decode(f[1]) };
    }

    case 'EICV': {
      const [major, minor] = decode(FORMATS.eIncompatible, payload) as number[];
      return { type: 'incompatible', major: major!, minor: minor! };
    }

    default:
      return { type: 'unrecognised', code, payload };
  }
}

/** Human-readable one-liner for the log panel. */
export function describeMessage(msg: BarrierMessage): string {
  switch (msg.type) {
    case 'hello': return `hello v${msg.major}.${msg.minor}`;
    case 'helloBack': return `helloBack v${msg.major}.${msg.minor} as "${msg.name}"`;
    case 'enter': return `enter at ${msg.x},${msg.y} seq=${msg.sequence} mods=0x${msg.modifiers.toString(16)}`;
    case 'grabClipboard': return `grabClipboard id=${msg.id} seq=${msg.sequence}`;
    case 'screenSaver': return `screenSaver ${msg.started ? 'started' : 'stopped'}`;
    case 'keyDown': return `keyDown key=0x${msg.key.toString(16)} mods=0x${msg.modifiers.toString(16)} btn=${msg.button}`;
    case 'keyRepeat': return `keyRepeat key=0x${msg.key.toString(16)} x${msg.count}`;
    case 'keyUp': return `keyUp key=0x${msg.key.toString(16)} btn=${msg.button}`;
    case 'mouseDown': return `mouseDown ${msg.button}`;
    case 'mouseUp': return `mouseUp ${msg.button}`;
    case 'mouseMove': return `mouseMove ${msg.x},${msg.y}`;
    case 'mouseRelMove': return `mouseRelMove ${msg.dx},${msg.dy}`;
    case 'mouseWheel': return `mouseWheel ${msg.dx},${msg.dy}`;
    case 'clipboardData': return `clipboardData id=${msg.id} mark=${msg.mark} ${msg.data.length}B`;
    case 'screenInfo': return `screenInfo ${msg.info.width}x${msg.info.height} at ${msg.info.x},${msg.info.y}`;
    case 'setOptions': return `setOptions ${msg.options.map((o) => `${optionName(o.code)}=${o.value}`).join(' ')}`;
    case 'fileTransfer': return `fileTransfer mark=${msg.mark} ${msg.data.length}B`;
    case 'dragInfo': return `dragInfo ${msg.count} item(s)`;
    case 'incompatible': return `incompatible: server speaks v${msg.major}.${msg.minor}`;
    case 'unrecognised': return `unrecognised code "${msg.code}" (${msg.payload.length}B)`;
    default: return msg.type;
  }
}
