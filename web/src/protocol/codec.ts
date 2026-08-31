/*
 * Open-Source-KVM -- browser console
 *
 * Binary codec for the Barrier wire protocol.
 *
 * This is a direct port of the encoding rules implemented by the C++ core, and
 * it must stay byte-for-byte compatible with it. The authoritative sources are:
 *
 *   src/lib/barrier/PacketStreamFilter.cpp  -- outer packet framing
 *   src/lib/barrier/ProtocolUtil.cpp        -- format-string encoding
 *   src/lib/barrier/protocol_types.h/.cpp   -- message codes and formats
 *
 * The rules, verified against those files:
 *
 *   * Every packet on the stream is a 4-byte big-endian payload length
 *     followed by exactly that many payload bytes. The length does NOT count
 *     itself (PacketStreamFilter::write).
 *   * Integers are big-endian and unsigned on the wire. `%1i`, `%2i` and `%4i`
 *     select the width in bytes; the C++ side asserts the width is 1, 2 or 4.
 *   * `%1I`, `%2I`, `%4I` encode a vector: a 4-byte big-endian element count
 *     followed by that many elements of the given width.
 *   * `%s` encodes a byte string as a 4-byte big-endian length followed by the
 *     raw bytes.
 *   * `%%` is a literal '%'. Any other character in a format string is a
 *     literal byte.
 *
 * Signedness is a decoding concern rather than an encoding one: the wire is
 * unsigned, and fields that are logically signed (mouse coordinates, wheel
 * deltas) are two's-complement values that the reader reinterprets.
 */

/** Mirrors PROTOCOL_MAX_STRING_LENGTH in src/lib/barrier/protocol_types.h. */
export const PROTOCOL_MAX_STRING_LENGTH = 1024 * 1024;

/** Mirrors PROTOCOL_MAX_LIST_LENGTH in src/lib/barrier/protocol_types.h. */
export const PROTOCOL_MAX_LIST_LENGTH = 1024 * 1024;

/**
 * Upper bound on an inbound packet's payload before we treat the peer as
 * hostile or desynchronised. The C++ core has no equivalent ceiling on the
 * outer frame, which is one of the reasons a browser client should impose its
 * own: a 4-byte length field otherwise lets a peer ask us to buffer 4 GiB.
 */
export const MAX_PACKET_PAYLOAD = 4 * 1024 * 1024;

export class ProtocolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProtocolError';
  }
}

/** Thrown when a read needs more bytes than the buffer currently holds. */
export class ShortReadError extends ProtocolError {
  constructor(needed: number, available: number) {
    super(`short read: needed ${needed} bytes, have ${available}`);
    this.name = 'ShortReadError';
  }
}

/* -------------------------------------------------------------------------- */
/* Primitive writers                                                          */
/* -------------------------------------------------------------------------- */

export class ByteWriter {
  private buf: Uint8Array;
  private len = 0;

  constructor(initialCapacity = 64) {
    this.buf = new Uint8Array(initialCapacity);
  }

  private ensure(extra: number): void {
    const needed = this.len + extra;
    if (needed <= this.buf.length) return;
    let cap = this.buf.length * 2 || 64;
    while (cap < needed) cap *= 2;
    const next = new Uint8Array(cap);
    next.set(this.buf.subarray(0, this.len));
    this.buf = next;
  }

  u8(value: number): this {
    this.ensure(1);
    this.buf[this.len++] = value & 0xff;
    return this;
  }

  u16(value: number): this {
    this.ensure(2);
    this.buf[this.len++] = (value >>> 8) & 0xff;
    this.buf[this.len++] = value & 0xff;
    return this;
  }

  u32(value: number): this {
    this.ensure(4);
    // `>>> 0` keeps the value in the unsigned 32-bit domain so that negative
    // inputs are written as their two's-complement representation, which is
    // what the C++ side reads back into a UInt32.
    const v = value >>> 0;
    this.buf[this.len++] = (v >>> 24) & 0xff;
    this.buf[this.len++] = (v >>> 16) & 0xff;
    this.buf[this.len++] = (v >>> 8) & 0xff;
    this.buf[this.len++] = v & 0xff;
    return this;
  }

  int(width: 1 | 2 | 4, value: number): this {
    switch (width) {
      case 1: return this.u8(value);
      case 2: return this.u16(value);
      case 4: return this.u32(value);
    }
  }

  bytes(data: Uint8Array): this {
    this.ensure(data.length);
    this.buf.set(data, this.len);
    this.len += data.length;
    return this;
  }

  /** `%s`: 4-byte big-endian length, then the raw bytes. */
  string(data: Uint8Array | string): this {
    const raw = typeof data === 'string' ? encodeUtf8(data) : data;
    if (raw.length > PROTOCOL_MAX_STRING_LENGTH) {
      throw new ProtocolError(
        `string of ${raw.length} bytes exceeds PROTOCOL_MAX_STRING_LENGTH (${PROTOCOL_MAX_STRING_LENGTH})`,
      );
    }
    this.u32(raw.length);
    return this.bytes(raw);
  }

  /** `%1I` / `%2I` / `%4I`: 4-byte big-endian count, then the elements. */
  vector(width: 1 | 2 | 4, values: readonly number[]): this {
    if (values.length > PROTOCOL_MAX_LIST_LENGTH) {
      throw new ProtocolError(
        `list of ${values.length} items exceeds PROTOCOL_MAX_LIST_LENGTH (${PROTOCOL_MAX_LIST_LENGTH})`,
      );
    }
    this.u32(values.length);
    for (const value of values) this.int(width, value);
    return this;
  }

  /** ASCII literal, used for the 4-character message codes. */
  ascii(text: string): this {
    this.ensure(text.length);
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      if (code > 0x7f) {
        throw new ProtocolError(`non-ASCII character in literal: ${JSON.stringify(text)}`);
      }
      this.buf[this.len++] = code;
    }
    return this;
  }

  toUint8Array(): Uint8Array {
    return this.buf.slice(0, this.len);
  }

  get length(): number {
    return this.len;
  }
}

/* -------------------------------------------------------------------------- */
/* Primitive readers                                                          */
/* -------------------------------------------------------------------------- */

export class ByteReader {
  private pos = 0;

  constructor(private readonly data: Uint8Array) {}

  get offset(): number {
    return this.pos;
  }

  get remaining(): number {
    return this.data.length - this.pos;
  }

  private need(n: number): void {
    if (this.remaining < n) throw new ShortReadError(n, this.remaining);
  }

  u8(): number {
    this.need(1);
    return this.data[this.pos++]!;
  }

  u16(): number {
    this.need(2);
    const v = (this.data[this.pos]! << 8) | this.data[this.pos + 1]!;
    this.pos += 2;
    return v >>> 0;
  }

  u32(): number {
    this.need(4);
    const v =
      (this.data[this.pos]! * 0x1000000) +
      ((this.data[this.pos + 1]! << 16) |
        (this.data[this.pos + 2]! << 8) |
        this.data[this.pos + 3]!);
    this.pos += 4;
    return v >>> 0;
  }

  uint(width: 1 | 2 | 4): number {
    switch (width) {
      case 1: return this.u8();
      case 2: return this.u16();
      case 4: return this.u32();
    }
  }

  /**
   * Reads an unsigned field and reinterprets it as two's complement. Used for
   * the fields the C++ core stores in signed types (screen coordinates, wheel
   * deltas) but transmits through unsigned reads.
   */
  int(width: 1 | 2 | 4): number {
    const raw = this.uint(width);
    const bits = width * 8;
    const sign = 1 << (bits - 1);
    if (width === 4) {
      return raw >= 0x80000000 ? raw - 0x100000000 : raw;
    }
    return (raw & sign) !== 0 ? raw - (1 << bits) : raw;
  }

  bytes(n: number): Uint8Array {
    this.need(n);
    const out = this.data.subarray(this.pos, this.pos + n);
    this.pos += n;
    return out;
  }

  /** `%s`: 4-byte big-endian length, then the raw bytes. */
  stringBytes(): Uint8Array {
    const len = this.u32();
    if (len > PROTOCOL_MAX_STRING_LENGTH) {
      throw new ProtocolError(
        `string length ${len} exceeds PROTOCOL_MAX_STRING_LENGTH (${PROTOCOL_MAX_STRING_LENGTH})`,
      );
    }
    return this.bytes(len);
  }

  string(): string {
    return decodeUtf8(this.stringBytes());
  }

  /** `%1I` / `%2I` / `%4I`: 4-byte big-endian count, then the elements. */
  vector(width: 1 | 2 | 4): number[] {
    const count = this.u32();
    if (count > PROTOCOL_MAX_LIST_LENGTH) {
      throw new ProtocolError(
        `list length ${count} exceeds PROTOCOL_MAX_LIST_LENGTH (${PROTOCOL_MAX_LIST_LENGTH})`,
      );
    }
    // Guard before allocating: a bogus count with too few bytes behind it
    // would otherwise make us reserve a large array for data that cannot
    // arrive.
    this.need(count * width);
    const out: number[] = new Array<number>(count);
    for (let i = 0; i < count; i++) out[i] = this.uint(width);
    return out;
  }

  ascii(n: number): string {
    const raw = this.bytes(n);
    let out = '';
    for (const b of raw) out += String.fromCharCode(b);
    return out;
  }

  /** Peeks without consuming; returns fewer bytes than asked at end of input. */
  peekAscii(n: number): string {
    const end = Math.min(this.pos + n, this.data.length);
    let out = '';
    for (let i = this.pos; i < end; i++) out += String.fromCharCode(this.data[i]!);
    return out;
  }
}

/* -------------------------------------------------------------------------- */
/* Packet framing                                                              */
/* -------------------------------------------------------------------------- */

/** Wraps a payload in the 4-byte big-endian length prefix used on the wire. */
export function framePacket(payload: Uint8Array): Uint8Array {
  const out = new Uint8Array(4 + payload.length);
  const n = payload.length;
  out[0] = (n >>> 24) & 0xff;
  out[1] = (n >>> 16) & 0xff;
  out[2] = (n >>> 8) & 0xff;
  out[3] = n & 0xff;
  out.set(payload, 4);
  return out;
}

/**
 * Reassembles length-prefixed packets from an arbitrarily chunked byte stream.
 *
 * A WebSocket delivers messages, not a byte stream, but nothing guarantees that
 * one WebSocket frame equals one Barrier packet: the peer's TCP writes are
 * relayed as they arrive, so a frame may carry a partial packet or several
 * whole ones. This buffers across frames accordingly.
 */
export class PacketAssembler {
  private buf = new Uint8Array(0);

  constructor(private readonly maxPayload = MAX_PACKET_PAYLOAD) {}

  /** Feeds raw bytes in and returns every complete packet payload they yield. */
  push(chunk: Uint8Array): Uint8Array[] {
    if (this.buf.length === 0) {
      this.buf = chunk.slice();
    } else {
      const merged = new Uint8Array(this.buf.length + chunk.length);
      merged.set(this.buf);
      merged.set(chunk, this.buf.length);
      this.buf = merged;
    }

    const packets: Uint8Array[] = [];
    let offset = 0;

    for (;;) {
      if (this.buf.length - offset < 4) break;
      const size =
        (this.buf[offset]! * 0x1000000) +
        ((this.buf[offset + 1]! << 16) | (this.buf[offset + 2]! << 8) | this.buf[offset + 3]!);

      if (size > this.maxPayload) {
        throw new ProtocolError(
          `packet payload of ${size} bytes exceeds the ${this.maxPayload}-byte ceiling; refusing to buffer it`,
        );
      }
      if (this.buf.length - offset - 4 < size) break;

      packets.push(this.buf.slice(offset + 4, offset + 4 + size));
      offset += 4 + size;
    }

    this.buf = offset === 0 ? this.buf : this.buf.slice(offset);
    return packets;
  }

  /** Bytes held back waiting for the rest of a packet. */
  get pending(): number {
    return this.buf.length;
  }

  reset(): void {
    this.buf = new Uint8Array(0);
  }
}

/* -------------------------------------------------------------------------- */
/* Format-string driven encode/decode                                          */
/* -------------------------------------------------------------------------- */

export type FormatValue = number | string | Uint8Array | readonly number[];

type Step =
  | { kind: 'literal'; bytes: Uint8Array }
  | { kind: 'int'; width: 1 | 2 | 4 }
  | { kind: 'vector'; width: 1 | 2 | 4 }
  | { kind: 'string' };

const formatCache = new Map<string, Step[]>();

/**
 * Parses a Barrier format string (for example `"DKDN%2i%2i%2i"`) into steps.
 *
 * Mirrors the switch in ProtocolUtil::writef / ProtocolUtil::readf: a `%`
 * followed by an optional width digit and then `i`, `I` or `s`; `%%` is a
 * literal percent; everything else is a literal byte.
 */
export function parseFormat(fmt: string): Step[] {
  const cached = formatCache.get(fmt);
  if (cached) return cached;

  const steps: Step[] = [];
  const literal: number[] = [];

  const flushLiteral = (): void => {
    if (literal.length > 0) {
      steps.push({ kind: 'literal', bytes: Uint8Array.from(literal) });
      literal.length = 0;
    }
  };

  for (let i = 0; i < fmt.length; i++) {
    const ch = fmt[i]!;
    if (ch !== '%') {
      const code = ch.charCodeAt(0);
      if (code > 0x7f) throw new ProtocolError(`non-ASCII byte in format string: ${fmt}`);
      literal.push(code);
      continue;
    }

    i++;
    if (i >= fmt.length) throw new ProtocolError(`format string ends with '%': ${fmt}`);

    let width = 0;
    while (i < fmt.length && fmt[i]! >= '0' && fmt[i]! <= '9') {
      width = width * 10 + (fmt.charCodeAt(i) - 0x30);
      i++;
    }
    if (i >= fmt.length) throw new ProtocolError(`truncated conversion in format string: ${fmt}`);

    const conv = fmt[i]!;
    switch (conv) {
      case '%':
        literal.push(0x25);
        break;
      case 'i':
      case 'I':
        if (width !== 1 && width !== 2 && width !== 4) {
          throw new ProtocolError(`invalid integer width ${width} in format string: ${fmt}`);
        }
        flushLiteral();
        steps.push({ kind: conv === 'i' ? 'int' : 'vector', width: width as 1 | 2 | 4 });
        break;
      case 's':
        if (width !== 0) throw new ProtocolError(`'%s' takes no width in format string: ${fmt}`);
        flushLiteral();
        steps.push({ kind: 'string' });
        break;
      default:
        throw new ProtocolError(`unknown conversion '%${conv}' in format string: ${fmt}`);
    }
  }

  flushLiteral();
  formatCache.set(fmt, steps);
  return steps;
}

/** Encodes `args` according to `fmt`, producing a bare payload (unframed). */
export function encode(fmt: string, ...args: readonly FormatValue[]): Uint8Array {
  const steps = parseFormat(fmt);
  const writer = new ByteWriter(64);
  let argIndex = 0;

  const nextArg = (what: string): FormatValue => {
    if (argIndex >= args.length) {
      throw new ProtocolError(`format ${JSON.stringify(fmt)} needs an argument for ${what}`);
    }
    return args[argIndex++]!;
  };

  for (const step of steps) {
    switch (step.kind) {
      case 'literal':
        writer.bytes(step.bytes);
        break;
      case 'int': {
        const v = nextArg('an integer');
        if (typeof v !== 'number') throw new ProtocolError(`expected a number, got ${typeof v}`);
        writer.int(step.width, v);
        break;
      }
      case 'vector': {
        const v = nextArg('a list');
        if (!Array.isArray(v)) throw new ProtocolError(`expected an array, got ${typeof v}`);
        writer.vector(step.width, v as readonly number[]);
        break;
      }
      case 'string': {
        const v = nextArg('a string');
        if (typeof v !== 'string' && !(v instanceof Uint8Array)) {
          throw new ProtocolError(`expected a string or Uint8Array, got ${typeof v}`);
        }
        writer.string(v);
        break;
      }
    }
  }

  if (argIndex !== args.length) {
    throw new ProtocolError(
      `format ${JSON.stringify(fmt)} consumed ${argIndex} of ${args.length} arguments`,
    );
  }
  return writer.toUint8Array();
}

/** Encodes and frames in one step, ready to hand to a transport. */
export function encodePacket(fmt: string, ...args: readonly FormatValue[]): Uint8Array {
  return framePacket(encode(fmt, ...args));
}

/**
 * Decodes a payload according to `fmt`, returning the conversion results in
 * order. Literal bytes in the format are verified rather than skipped, so a
 * mismatched message code is reported instead of silently misparsed.
 */
export function decode(fmt: string, payload: Uint8Array): FormatValue[] {
  const steps = parseFormat(fmt);
  const reader = new ByteReader(payload);
  const out: FormatValue[] = [];

  for (const step of steps) {
    switch (step.kind) {
      case 'literal': {
        const actual = reader.bytes(step.bytes.length);
        for (let i = 0; i < step.bytes.length; i++) {
          if (actual[i] !== step.bytes[i]) {
            throw new ProtocolError(
              `literal mismatch in ${JSON.stringify(fmt)} at payload offset ${reader.offset - step.bytes.length + i}`,
            );
          }
        }
        break;
      }
      case 'int':
        out.push(reader.uint(step.width));
        break;
      case 'vector':
        out.push(reader.vector(step.width));
        break;
      case 'string':
        out.push(reader.stringBytes());
        break;
    }
  }
  return out;
}

/* -------------------------------------------------------------------------- */
/* Text helpers                                                                */
/* -------------------------------------------------------------------------- */

const utf8Encoder = new TextEncoder();
// `fatal: false` matters: the C++ core treats clipboard and screen-name
// payloads as opaque bytes, so a peer can legitimately hand us data that is not
// valid UTF-8. Replacing bad sequences beats throwing away the message.
const utf8Decoder = new TextDecoder('utf-8', { fatal: false });

export function encodeUtf8(text: string): Uint8Array {
  return utf8Encoder.encode(text);
}

export function decodeUtf8(data: Uint8Array): string {
  return utf8Decoder.decode(data);
}
