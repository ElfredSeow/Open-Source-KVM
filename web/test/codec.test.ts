import { describe, expect, it } from 'vitest';

import {
  ByteReader,
  ByteWriter,
  MAX_PACKET_PAYLOAD,
  PacketAssembler,
  PROTOCOL_MAX_LIST_LENGTH,
  PROTOCOL_MAX_STRING_LENGTH,
  ProtocolError,
  decode,
  encode,
  framePacket,
  parseFormat,
} from '../src/protocol/codec.js';

/**
 * Golden vectors below are derived by hand from the C++ encoder rules in
 * src/lib/barrier/ProtocolUtil.cpp and src/lib/barrier/PacketStreamFilter.cpp.
 * They are written out byte by byte on purpose: if someone "simplifies" the
 * codec into a different layout, these fail rather than quietly desyncing a
 * real connection.
 */

const bytes = (...values: number[]): Uint8Array => Uint8Array.from(values);
const ascii = (text: string): number[] => [...text].map((c) => c.charCodeAt(0));

describe('format string parsing', () => {
  it('splits literals and conversions', () => {
    expect(parseFormat('DKDN%2i%2i%2i')).toEqual([
      { kind: 'literal', bytes: bytes(...ascii('DKDN')) },
      { kind: 'int', width: 2 },
      { kind: 'int', width: 2 },
      { kind: 'int', width: 2 },
    ]);
  });

  it('treats %% as a literal percent', () => {
    expect(parseFormat('%%')).toEqual([{ kind: 'literal', bytes: bytes(0x25) }]);
  });

  it('rejects an unsupported integer width', () => {
    expect(() => parseFormat('X%3i')).toThrow(ProtocolError);
  });

  it('rejects a width on %s', () => {
    expect(() => parseFormat('X%4s')).toThrow(ProtocolError);
  });

  it('rejects an unknown conversion', () => {
    expect(() => parseFormat('X%2q')).toThrow(ProtocolError);
  });

  it('rejects a trailing percent', () => {
    expect(() => parseFormat('X%')).toThrow(ProtocolError);
  });
});

describe('integer encoding', () => {
  it('writes big-endian widths', () => {
    expect(new ByteWriter().u8(0xab).toUint8Array()).toEqual(bytes(0xab));
    expect(new ByteWriter().u16(0x1234).toUint8Array()).toEqual(bytes(0x12, 0x34));
    expect(new ByteWriter().u32(0x12345678).toUint8Array()).toEqual(bytes(0x12, 0x34, 0x56, 0x78));
  });

  it('writes negative values as two’s complement', () => {
    // Screen coordinates are SInt32 in the core but travel through unsigned
    // writes, so -1 must land as 0xFFFF in a 2-byte field.
    expect(new ByteWriter().u16(-1).toUint8Array()).toEqual(bytes(0xff, 0xff));
    expect(new ByteWriter().u32(-1).toUint8Array()).toEqual(bytes(0xff, 0xff, 0xff, 0xff));
  });

  it('reads unsigned values above the signed 32-bit range', () => {
    const r = new ByteReader(bytes(0xff, 0xff, 0xff, 0xff));
    expect(r.u32()).toBe(0xffffffff);
  });

  it('round-trips signed reinterpretation', () => {
    for (const value of [-32768, -1, 0, 1, 32767]) {
      const encoded = new ByteWriter().u16(value).toUint8Array();
      expect(new ByteReader(encoded).int(2)).toBe(value);
    }
    for (const value of [-2147483648, -1, 0, 1, 2147483647]) {
      const encoded = new ByteWriter().u32(value).toUint8Array();
      expect(new ByteReader(encoded).int(4)).toBe(value);
    }
  });
});

describe('%s string encoding', () => {
  it('prefixes with a 4-byte big-endian length', () => {
    const out = encode('%s', 'hi');
    expect(out).toEqual(bytes(0, 0, 0, 2, 0x68, 0x69));
  });

  it('handles an empty string', () => {
    expect(encode('%s', '')).toEqual(bytes(0, 0, 0, 0));
  });

  it('encodes multi-byte UTF-8 by byte length, not code-point count', () => {
    // "é" is two bytes in UTF-8; the length field must say 2.
    expect(encode('%s', 'é')).toEqual(bytes(0, 0, 0, 2, 0xc3, 0xa9));
  });

  it('refuses a string beyond PROTOCOL_MAX_STRING_LENGTH', () => {
    const writer = new ByteWriter();
    const huge = new Uint8Array(PROTOCOL_MAX_STRING_LENGTH + 1);
    expect(() => writer.string(huge)).toThrow(/PROTOCOL_MAX_STRING_LENGTH/);
  });

  it('refuses to decode a declared length beyond the ceiling', () => {
    // Length field claims 2 MiB, which the C++ reader also rejects.
    const payload = bytes(0x00, 0x20, 0x00, 0x00);
    expect(() => new ByteReader(payload).stringBytes()).toThrow(/PROTOCOL_MAX_STRING_LENGTH/);
  });
});

describe('%I vector encoding', () => {
  it('prefixes with a 4-byte count then fixed-width elements', () => {
    expect(encode('%4I', [1, 2])).toEqual(
      bytes(0, 0, 0, 2, 0, 0, 0, 1, 0, 0, 0, 2),
    );
    expect(encode('%2I', [0x0102])).toEqual(bytes(0, 0, 0, 1, 0x01, 0x02));
    expect(encode('%1I', [7, 8, 9])).toEqual(bytes(0, 0, 0, 3, 7, 8, 9));
  });

  it('round-trips', () => {
    const values = [0, 1, 0xffffffff];
    const [out] = decode('%4I', encode('%4I', values));
    expect(out).toEqual(values);
  });

  it('refuses a count beyond PROTOCOL_MAX_LIST_LENGTH', () => {
    expect(() => new ByteWriter().vector(4, new Array<number>(PROTOCOL_MAX_LIST_LENGTH + 1).fill(0)))
      .toThrow(/PROTOCOL_MAX_LIST_LENGTH/);
  });

  it('does not allocate for a count the payload cannot back', () => {
    // A hostile peer claims 100000 elements but sends none. The reader must
    // fail on the short read rather than reserving the array first.
    const payload = bytes(0x00, 0x01, 0x86, 0xa0);
    expect(() => new ByteReader(payload).vector(4)).toThrow(/short read/);
  });
});

describe('literal verification on decode', () => {
  it('rejects a payload whose message code does not match the format', () => {
    const wrong = Uint8Array.from([...ascii('DKUP'), 0, 1, 0, 2, 0, 3]);
    expect(() => decode('DKDN%2i%2i%2i', wrong)).toThrow(/literal mismatch/);
  });
});

describe('argument arity', () => {
  it('rejects too few arguments', () => {
    expect(() => encode('DKDN%2i%2i%2i', 1, 2)).toThrow(/needs an argument/);
  });

  it('rejects too many arguments', () => {
    expect(() => encode('DKDN%2i%2i%2i', 1, 2, 3, 4)).toThrow(/consumed 3 of 4/);
  });
});

describe('packet framing', () => {
  it('prefixes the payload length, excluding the prefix itself', () => {
    expect(framePacket(bytes(1, 2, 3))).toEqual(bytes(0, 0, 0, 3, 1, 2, 3));
    expect(framePacket(new Uint8Array(0))).toEqual(bytes(0, 0, 0, 0));
  });

  it('frames a real keep-alive exactly as the C++ core does', () => {
    // CALV has no fields: 4-byte length of 4, then the four code bytes.
    expect(framePacket(encode('CALV'))).toEqual(bytes(0, 0, 0, 4, ...ascii('CALV')));
  });
});

describe('PacketAssembler', () => {
  const packet = (payload: number[]): number[] => [...framePacket(bytes(...payload))];

  it('returns a whole packet delivered in one chunk', () => {
    const a = new PacketAssembler();
    const out = a.push(bytes(...packet(ascii('CNOP'))));
    expect(out).toHaveLength(1);
    expect(out[0]).toEqual(bytes(...ascii('CNOP')));
  });

  it('reassembles a packet split across chunks', () => {
    const a = new PacketAssembler();
    const whole = packet(ascii('CALV'));
    expect(a.push(bytes(...whole.slice(0, 2)))).toHaveLength(0);
    expect(a.push(bytes(...whole.slice(2, 5)))).toHaveLength(0);
    const out = a.push(bytes(...whole.slice(5)));
    expect(out).toHaveLength(1);
    expect(out[0]).toEqual(bytes(...ascii('CALV')));
  });

  it('returns several packets arriving in one chunk', () => {
    const a = new PacketAssembler();
    const out = a.push(bytes(...packet(ascii('CNOP')), ...packet(ascii('CALV'))));
    expect(out).toHaveLength(2);
    expect(out[1]).toEqual(bytes(...ascii('CALV')));
  });

  it('keeps a trailing partial packet buffered', () => {
    const a = new PacketAssembler();
    const out = a.push(bytes(...packet(ascii('CNOP')), 0, 0, 0));
    expect(out).toHaveLength(1);
    expect(a.pending).toBe(3);
  });

  it('handles a zero-length payload without stalling', () => {
    const a = new PacketAssembler();
    const out = a.push(bytes(0, 0, 0, 0, ...packet(ascii('CNOP'))));
    expect(out).toHaveLength(2);
    expect(out[0]).toEqual(new Uint8Array(0));
  });

  it('refuses an absurd declared payload rather than buffering it', () => {
    const a = new PacketAssembler();
    // 0x7FFFFFFF bytes: the C++ core has no ceiling here, which is exactly why
    // the browser client imposes one.
    expect(() => a.push(bytes(0x7f, 0xff, 0xff, 0xff))).toThrow(/exceeds the/);
  });

  it('accepts a payload at the ceiling', () => {
    const a = new PacketAssembler();
    const header = bytes(
      (MAX_PACKET_PAYLOAD >>> 24) & 0xff,
      (MAX_PACKET_PAYLOAD >>> 16) & 0xff,
      (MAX_PACKET_PAYLOAD >>> 8) & 0xff,
      MAX_PACKET_PAYLOAD & 0xff,
    );
    expect(a.push(header)).toHaveLength(0);
    expect(a.pending).toBe(4);
  });

  it('resets cleanly', () => {
    const a = new PacketAssembler();
    a.push(bytes(0, 0, 0, 9));
    a.reset();
    expect(a.pending).toBe(0);
  });
});
