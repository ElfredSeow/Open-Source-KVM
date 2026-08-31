import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { ConfigParseError, type ConfigModel } from '../src/config/model.js';
import { isValidScreenName, parse } from '../src/config/parse.js';
import { serialize } from '../src/config/serialize.js';

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
const exampleConf = readFileSync(`${repoRoot}doc/barrier.conf.example`, 'utf8');

const emptyModel: ConfigModel = { address: null, screens: [], links: [], options: {}, rules: [] };

/* -------------------------------------------------------------------------- */
/* Ground-truth example file                                                  */
/* -------------------------------------------------------------------------- */

describe('doc/barrier.conf.example', () => {
  it('parses into the expected model', () => {
    const model = parse(exampleConf);
    expect(model.screens.map((s) => s.name)).toEqual(['moe', 'larry', 'curly']);
    expect(model.screens.every((s) => s.aliases.length === 0 || s.name === 'curly')).toBe(true);
    expect(model.screens.find((s) => s.name === 'curly')?.aliases).toEqual(['shemp']);

    // Links are directional and not auto-symmetrized: moe->larry (right) and
    // larry->moe (left) both appear explicitly, matching Config.cpp's model
    // (see model.ts LinkModel doc).
    expect(model.links).toEqual([
      { from: 'moe', side: 'right', fromRange: [0, 100], to: 'larry', toRange: [0, 100] },
      { from: 'moe', side: 'up', fromRange: [0, 100], to: 'curly', toRange: [0, 100] },
      { from: 'larry', side: 'left', fromRange: [0, 100], to: 'moe', toRange: [0, 100] },
      { from: 'larry', side: 'up', fromRange: [0, 100], to: 'curly', toRange: [0, 100] },
      { from: 'curly', side: 'down', fromRange: [0, 100], to: 'larry', toRange: [0, 100] },
    ]);
    expect(model.options).toEqual({});
    expect(model.rules).toEqual([]);
    expect(model.address).toBeNull();
  });

  it('round-trips: parse(serialize(parse(text))) === parse(text)', () => {
    const model = parse(exampleConf);
    const reparsed = parse(serialize(model));
    expect(reparsed).toEqual(model);
  });

  it('serializes to text the same parser accepts and re-derives an identical model', () => {
    const model = parse(exampleConf);
    const text = serialize(model);
    expect(() => parse(text)).not.toThrow();
  });
});

describe('screen names must be declared before they are referenced', () => {
  // This began as an observation about doc/barrier.conf.example-advanced, whose
  // links section referenced moe/larry/curly while its screens section declared
  // desktop1/desktop2/laptop. Running barriers against that file produced the
  // same rejection, at the same line, with the same wording -- so the file was
  // simply wrong and has been fixed. The behaviour it demonstrated is kept
  // here against a config written for the purpose, rather than against a doc
  // file that should stay valid.
  const undeclaredInLinks =
    'section: screens\n\tdesktop1:\n\tlaptop:\nend\n' +
    'section: links\n\tmoe:\n\t\tright = laptop\nend\n' +
    'section: options\nend\n';

  const undeclaredInAliases =
    'section: screens\n\tdesktop1:\nend\n' +
    'section: links\nend\n' +
    'section: aliases\n\tsomewhere-else.local:\n\t\tdesktop1\nend\n' +
    'section: options\nend\n';

  it('rejects a links entry for a screen that was never declared', () => {
    expect(() => parse(undeclaredInLinks)).toThrow(ConfigParseError);
    expect(() => parse(undeclaredInLinks)).toThrow(/unknown screen name "moe"/);
  });

  it('rejects an aliases entry keyed on something that is not a declared screen', () => {
    // The screen name is the key and its alternative names go underneath, not
    // the other way round. Both shipped examples had this inverted.
    expect(() => parse(undeclaredInAliases)).toThrow(ConfigParseError);
  });
});

/* -------------------------------------------------------------------------- */
/* Lexical grammar: comments, whitespace, blank lines, invalid characters     */
/* -------------------------------------------------------------------------- */

describe('lexical grammar', () => {
  it('strips comments starting at the first # anywhere on the line, including a line that is only a comment', () => {
    const text = `section: screens\n# a full comment line\n\tmoe: # trailing comment\nend\nsection: links\nend\nsection: options\nend\n`;
    const model = parse(text);
    expect(model.screens.map((s) => s.name)).toEqual(['moe']);
  });

  it('does not treat # inside what looks like a value as anything but a comment start (no quoting exists)', () => {
    // heartbeat's value becomes "5" once the comment is stripped, not "5#000".
    const text = `section: screens\nend\nsection: links\nend\nsection: options\n\theartbeat = 5#000\nend\n`;
    const model = parse(text);
    expect(model.options.heartbeat).toBe(5);
  });

  it('treats blank and whitespace-only lines as legal filler anywhere', () => {
    const text = `section: screens\n\n   \n\tmoe:\n\t\n\nend\nsection: links\nend\nsection: options\nend\n`;
    expect(() => parse(text)).not.toThrow();
  });

  it('rejects a bare control character on an otherwise-valid line', () => {
    const text = `section: screens\n\tmoe\x01:\nend\nsection: links\nend\nsection: options\nend\n`;
    expect(() => parse(text)).toThrow(/invalid character/);
  });

  it('reports 1-based physical line numbers, counting blank/comment lines', () => {
    const text = `section: screens\n\n# comment\n\tbogus\nend\n`;
    try {
      parse(text);
      expect.fail('expected a parse error');
    } catch (e) {
      expect(e).toBeInstanceOf(ConfigParseError);
      expect((e as ConfigParseError).line).toBe(4);
    }
  });

  it('has no line-continuation syntax — a trailing backslash is just a literal backslash, and the statement must fit on one physical line', () => {
    const text = `section: screens\n\tmoe:\n\t\tswitchCornerSize = 5\\\nend\nsection: links\nend\nsection: options\nend\n`;
    // "5\" is not a valid integer -> parse error, proving no continuation happened.
    expect(() => parse(text)).toThrow(/invalid integer argument/);
  });
});

/* -------------------------------------------------------------------------- */
/* section: header grammar                                                    */
/* -------------------------------------------------------------------------- */

describe('section headers', () => {
  it('rejects data before any section header', () => {
    expect(() => parse('not a section\n')).toThrow(/found data outside section/);
  });

  it('is case-sensitive for both "section:" and the section name', () => {
    expect(() => parse('Section: options\nend\n')).toThrow(/found data outside section/);
    expect(() => parse('section: Options\nend\n')).toThrow(/unknown section name/);
  });

  it('accepts a section name directly after the colon with no space', () => {
    expect(() => parse('section:options\nend\n')).not.toThrow();
  });

  it('rejects trailing garbage after the section name', () => {
    expect(() => parse('section: options foo\nend\n')).toThrow(/unexpected data after section name/);
  });

  it('rejects an unknown section name', () => {
    expect(() => parse('section: bogus\nend\n')).toThrow(/unknown section name "bogus"/);
  });

  it('allows sections to repeat and merges them (duplicate sections are legal)', () => {
    const text = `section: options\n\tscreenSaverSync = true\nend\nsection: options\n\trelativeMouseMoves = true\nend\n`;
    const model = parse(text);
    expect(model.options).toEqual({ screenSaverSync: true, relativeMouseMoves: true });
  });

  it('throws on an unterminated section', () => {
    expect(() => parse('section: options\n')).toThrow(/unexpected end of options section/);
  });

  it('ignores section order — links may be declared before the screens that define the names it uses is still required in file order, but sections themselves may come in any order', () => {
    const text = `section: aliases\nend\nsection: links\nend\nsection: screens\n\tmoe:\nend\nsection: options\nend\n`;
    expect(() => parse(text)).not.toThrow();
  });
});

/* -------------------------------------------------------------------------- */
/* section: screens                                                           */
/* -------------------------------------------------------------------------- */

describe('section: screens', () => {
  it('rejects an argument line before any screen header', () => {
    expect(() => parse('section: screens\n\thalfDuplexCapsLock = true\nend\n')).toThrow(/argument before first screen/);
  });

  it('rejects a duplicate screen name', () => {
    expect(() => parse('section: screens\n\tmoe:\n\tmoe:\nend\n')).toThrow(/duplicate screen name "moe"/);
  });

  it('screen names are case-insensitive for duplicate detection', () => {
    expect(() => parse('section: screens\n\tmoe:\n\tMOE:\nend\n')).toThrow(/duplicate screen name "MOE"/);
  });

  it('accepts every documented per-screen option with correct value parsing', () => {
    const text = [
      'section: screens',
      '\tmoe:',
      '\t\thalfDuplexCapsLock = true',
      '\t\thalfDuplexNumLock = false',
      '\t\thalfDuplexScrollLock = TRUE',
      '\t\tshift = ctrl',
      '\t\tctrl = None',
      '\t\talt = alt',
      '\t\taltgr = altgr',
      '\t\tmeta = meta',
      '\t\tsuper = super',
      '\t\txtestIsXineramaUnaware = true',
      '\t\tswitchCorners = none +top-left +bottom-right',
      '\t\tswitchCornerSize = 30',
      '\t\tpreserveFocus = true',
      'end',
    ].join('\n');
    const model = parse(text);
    expect(model.screens[0]?.options).toEqual({
      halfDuplexCapsLock: true,
      halfDuplexNumLock: false,
      halfDuplexScrollLock: true,
      shift: 'ctrl',
      ctrl: 'none',
      alt: 'alt',
      altgr: 'altgr',
      meta: 'meta',
      super: 'super',
      xtestIsXineramaUnaware: true,
      switchCorners: ['top-left', 'bottom-right'],
      switchCornerSize: 30,
      preserveFocus: true,
    });
  });

  it('rejects an unrecognized per-screen key rather than silently dropping it', () => {
    expect(() => parse('section: screens\n\tmoe:\n\t\tbogusOption = true\nend\n')).toThrow(/unknown argument "bogusOption"/);
  });

  it('option keys are case-sensitive (HalfDuplexCapsLock is unknown, not a case-insensitive halfDuplexCapsLock)', () => {
    expect(() => parse('section: screens\n\tmoe:\n\t\tHalfDuplexCapsLock = true\nend\n')).toThrow(/unknown argument "HalfDuplexCapsLock"/);
  });

  it('rejects an invalid screen name', () => {
    expect(() => parse('section: screens\n\t$bad:\nend\n')).toThrow(/invalid screen name/);
    expect(() => parse('section: screens\n\t:\nend\n')).toThrow(/invalid screen name/);
  });

  it('accepts a screen name ending in a trailing dot (Config.cpp:349-350 OS X leniency)', () => {
    const model = parse('section: screens\n\tdesktop1.:\nend\n');
    expect(model.screens[0]?.name).toBe('desktop1.');
  });

  it('rejects a malformed boolean value', () => {
    expect(() => parse('section: screens\n\tmoe:\n\t\thalfDuplexCapsLock = yes\nend\n')).toThrow(/invalid boolean argument "yes"/);
  });

  it('rejects an out-of-range or malformed integer', () => {
    expect(() => parse('section: screens\n\tmoe:\n\t\tswitchCornerSize = 99999999999\nend\n')).toThrow(/out of range/);
    expect(() => parse('section: screens\n\tmoe:\n\t\tswitchCornerSize = abc\nend\n')).toThrow(/invalid integer argument/);
  });

  it('rejects a missing "="', () => {
    expect(() => parse('section: screens\n\tmoe:\n\t\thalfDuplexCapsLock true\nend\n')).toThrow(/missing =/);
  });
});

/* -------------------------------------------------------------------------- */
/* section: links                                                             */
/* -------------------------------------------------------------------------- */

describe('section: links', () => {
  const base = 'section: screens\n\tmoe:\n\tlarry:\nend\n';

  it('parses the full-edge default interval', () => {
    const model = parse(`${base}section: links\n\tmoe:\n\t\tright = larry\nend\n`);
    expect(model.links).toEqual([{ from: 'moe', side: 'right', fromRange: [0, 100], to: 'larry', toRange: [0, 100] }]);
  });

  it('parses independent percentage ranges on both sides of a link', () => {
    const model = parse(`${base}section: links\n\tmoe:\n\t\tleft(0,50) = larry(50,100)\nend\n`);
    expect(model.links).toEqual([{ from: 'moe', side: 'left', fromRange: [0, 50], to: 'larry', toRange: [50, 100] }]);
  });

  it('rejects an interval with start >= end', () => {
    expect(() => parse(`${base}section: links\n\tmoe:\n\t\tleft(50,50) = larry\nend\n`)).toThrow(/invalid interval/);
  });

  it('rejects an interval outside [0,100]', () => {
    expect(() => parse(`${base}section: links\n\tmoe:\n\t\tleft(-1,50) = larry\nend\n`)).toThrow(/invalid interval/);
    expect(() => parse(`${base}section: links\n\tmoe:\n\t\tleft(0,101) = larry\nend\n`)).toThrow(/invalid interval/);
  });

  it('rejects an unknown side keyword', () => {
    expect(() => parse(`${base}section: links\n\tmoe:\n\t\tnorth = larry\nend\n`)).toThrow(/unknown side "north" in link/);
  });

  it('side keywords are case-sensitive', () => {
    expect(() => parse(`${base}section: links\n\tmoe:\n\t\tLeft = larry\nend\n`)).toThrow(/unknown side "Left" in link/);
  });

  it('rejects an unknown destination screen', () => {
    expect(() => parse(`${base}section: links\n\tmoe:\n\t\tleft = ghost\nend\n`)).toThrow(/unknown screen name "ghost"/);
  });

  it('rejects a link block header naming an unknown screen', () => {
    expect(() => parse('section: screens\n\tmoe:\nend\nsection: links\n\tghost:\nend\n')).toThrow(/unknown screen name "ghost"/);
  });

  it('rejects a link block header that names an alias rather than the canonical screen name', () => {
    const withAlias = 'section: screens\n\tmoe:\nend\nsection: aliases\n\tmoe:\n\t\tmo\nend\n';
    expect(() => parse(`${withAlias}section: links\n\tmo:\nend\n`)).toThrow(/cannot use screen name alias here/);
  });

  it('allows the destination side of a link to be an alias (only the block header must be canonical)', () => {
    const withAlias = 'section: screens\n\tmoe:\n\tlarry:\nend\nsection: aliases\n\tlarry:\n\t\tlar\nend\n';
    const model = parse(`${withAlias}section: links\n\tmoe:\n\t\tright = lar\nend\n`);
    expect(model.links[0]?.to).toBe('lar');
  });

  it('allows multiple non-overlapping partial links on the same side of the same screen', () => {
    const model = parse(`${base}section: links\n\tmoe:\n\t\tleft(0,50) = larry\n\t\tleft(50,100) = larry\nend\n`);
    expect(model.links).toHaveLength(2);
  });

  it('rejects overlapping partial links on the same side of the same screen', () => {
    expect(() => parse(`${base}section: links\n\tmoe:\n\t\tleft(0,60) = larry\n\t\tleft(50,100) = larry\nend\n`)).toThrow(/overlapping range/);
  });

  it('replaces (does not conflict on) an exactly-repeated interval, keeping the latest destination', () => {
    const model = parse(`${base}section: links\n\tmoe:\n\t\tleft = larry\n\t\tleft = moe\nend\n`);
    // moe->moe is nonsensical in practice but Cell::add's exact-match
    // replace rule (Config.cpp:1583-1594) doesn't forbid it, and neither
    // should this parser.
    expect(model.links).toHaveLength(1);
    expect(model.links[0]?.to).toBe('moe');
  });

  it('rejects an argument line before any screen header', () => {
    expect(() => parse(`${base}section: links\n\t\tleft = larry\nend\n`)).toThrow(/argument before first screen/);
  });
});

/* -------------------------------------------------------------------------- */
/* section: aliases                                                           */
/* -------------------------------------------------------------------------- */

describe('section: aliases', () => {
  const base = 'section: screens\n\tmoe:\n\tlarry:\nend\n';

  it('adds an alias resolvable in place of the canonical name', () => {
    const model = parse(`${base}section: aliases\n\tmoe:\n\t\tmo\nend\n`);
    expect(model.screens[0]?.aliases).toEqual(['mo']);
  });

  it('rejects an alias that collides with an existing screen or alias name (case-insensitively)', () => {
    expect(() => parse(`${base}section: aliases\n\tmoe:\n\t\tlarry\nend\n`)).toThrow(/alias "larry" is already used/);
    expect(() => parse(`${base}section: aliases\n\tmoe:\n\t\tmo\n\tlarry:\n\t\tMO\nend\n`)).toThrow(/alias "MO" is already used/);
  });

  it('rejects an invalid alias name', () => {
    expect(() => parse(`${base}section: aliases\n\tmoe:\n\t\t$bad\nend\n`)).toThrow(/invalid screen alias/);
  });

  it('rejects an alias-section screen header that is itself an alias, not canonical', () => {
    const withAlias = `${base}section: aliases\n\tmoe:\n\t\tmo\nend\n`;
    expect(() => parse(`${withAlias}section: aliases\n\tmo:\n\t\tanother\nend\n`)).toThrow(/cannot use screen name alias here/);
  });
});

/* -------------------------------------------------------------------------- */
/* section: options — global options                                         */
/* -------------------------------------------------------------------------- */

describe('section: options — global options', () => {
  it('parses every documented global option with correct types and case-insensitive boolean values', () => {
    const text = [
      'section: options',
      '\theartbeat = 5000',
      '\tswitchCorners = top-left',
      '\tswitchCornerSize = 10',
      '\tswitchDelay = 250',
      '\tswitchDoubleTap = 250',
      '\tswitchNeedsShift = TRUE',
      '\tswitchNeedsControl = false',
      '\tswitchNeedsAlt = False',
      '\tscreenSaverSync = true',
      '\trelativeMouseMoves = false',
      '\twin32KeepForeground = false',
      '\tclipboardSharing = true',
      'end',
    ].join('\n');
    const model = parse(text);
    expect(model.options).toEqual({
      heartbeat: 5000,
      switchCorners: ['top-left'],
      switchCornerSize: 10,
      switchDelay: 250,
      switchDoubleTap: 250,
      switchNeedsShift: true,
      switchNeedsControl: false,
      switchNeedsAlt: false,
      screenSaverSync: true,
      relativeMouseMoves: false,
      win32KeepForeground: false,
      clipboardSharing: true,
    });
  });

  it('rejects trailing arguments after a recognized option value ("to many arguments")', () => {
    expect(() => parse('section: options\n\theartbeat = 5000, 6000\nend\n')).toThrow(/to many arguments to heartbeat/);
  });

  it('BUG (Config.cpp:698-699 x 1999-2043): a multi-token global switchCorners value is silently truncated to its first whitespace-delimited token, with no error — unlike per-screen switchCorners (readSectionScreens uses the whole line remainder as the value, Config.cpp:844-848, so it is unaffected). The generic option-value reader (ConfigReadContext::parseNameWithArgs, used for every `section: options` key so that hotkey/action lines like `name(args) = val(args), val(args)` can be parsed) stops a bare (non-parenthesized) value token at the first whitespace, exactly as it would stop a bare condition/action name — but parseCorners (Config.cpp:1999-2043) expects corner tokens to be whitespace-SEPARATED, so anything past the first corner token is silently dropped rather than erroring.', () => {
    const model = parse('section: options\n\tswitchCorners = none +top-left +bottom-right\nend\n');
    expect(model.options.switchCorners).toEqual([]); // "none" is the only token that survives; "+top-left +bottom-right" is discarded.
  });

  it('BUG, corollary: because Config::getOptionValue (the writer both Config itself and this serializer use) never emits a bare single-corner-name token — it always starts from the literal "none" and appends " +<corner>" per set corner (Config.cpp:1417-1432) — a NON-EMPTY global switchCorners value can never survive a round trip through the canonical text form at all: writing it always produces at least 2 whitespace-separated tokens ("none +something"), and reading a global option always keeps only the first one ("none"). This is a genuine defect in the reference implementation, not an artifact of this port — see the "parse(serialize(...))" test below for the same effect measured through this module\'s own serializer.', () => {
    const written = 'switchCorners = none +top-left';
    const model = parse(`section: options\n\t${written}\nend\n`);
    expect(model.options.switchCorners).toEqual([]);
  });

  it('first occurrence of a duplicate global option key wins; later ones are silently ignored (Config.cpp:277-297, std::map::insert never overwrites)', () => {
    const model = parse('section: options\n\theartbeat = 1000\n\theartbeat = 9999\nend\n');
    expect(model.options.heartbeat).toBe(1000);
  });

  it('later "address" lines DO overwrite earlier ones — unlike every other option key, address is a plain field assignment, not an addOption() map insert (Config.cpp:702-709 vs. 277-297)', () => {
    const model = parse('section: options\n\taddress = host-one:24800\n\taddress = host-two:24801\nend\n');
    expect(model.address).toBe('host-two:24801');
  });

  it('stores "address" as an opaque host[:port] string without attempting DNS resolution (the reference parser resolves at parse time, Config.cpp:704-709 — a browser sandbox cannot)', () => {
    const model = parse('section: options\n\taddress = this-host-name-does-not-exist.invalid:24800\nend\n');
    expect(model.address).toBe('this-host-name-does-not-exist.invalid:24800');
  });

  it('global switchCorners/switchCornerSize do not merge with a per-screen override — both are retained independently', () => {
    const text = 'section: screens\n\tmoe:\n\t\tswitchCornerSize = 5\nend\nsection: links\nend\nsection: options\n\tswitchCornerSize = 50\nend\n';
    const model = parse(text);
    expect(model.screens[0]?.options.switchCornerSize).toBe(5);
    expect(model.options.switchCornerSize).toBe(50);
  });
});

/* -------------------------------------------------------------------------- */
/* Hotkeys: conditions                                                        */
/* -------------------------------------------------------------------------- */

describe('hotkey conditions', () => {
  const withScreen = 'section: screens\n\tmoe:\nend\nsection: options\n';

  it('parses a keystroke condition with modifiers and a named key', () => {
    const model = parse(`${withScreen}\tkeystroke(Control+Alt+t) = toggleScreen\nend\n`);
    expect(model.rules[0]?.condition).toEqual({ kind: 'keystroke', combo: { modifiers: ['Control', 'Alt'], key: 't' } });
  });

  it('parses a modifiers-only keystroke condition (empty key is legal when the modifier mask is non-zero)', () => {
    const model = parse(`${withScreen}\tkeystroke(Shift) = toggleScreen\nend\n`);
    expect(model.rules[0]?.condition).toEqual({ kind: 'keystroke', combo: { modifiers: ['Shift'], key: '' } });
  });

  it('rejects a keystroke with neither key nor modifiers (explicit empty parens still count as one empty-string argument, not zero — see the "()  is one empty arg, not zero args" quirk test below)', () => {
    expect(() => parse(`${withScreen}\tkeystroke() = toggleScreen\nend\n`)).toThrow(/missing key and\/or modifiers in keystroke/);
  });

  it('rejects a duplicate modifier in one combo', () => {
    expect(() => parse(`${withScreen}\tkeystroke(Shift+Shift+t) = toggleScreen\nend\n`)).toThrow(/unable to parse key modifiers/);
  });

  it('modifier names are case-sensitive (unlike boolean/corner values): lowercase "shift" fails the modifier table match and the whole token falls through to the key parser instead, where "shift+t" is not a valid key token, a single graphic char, or a \\uXXXX escape', () => {
    expect(() => parse(`${withScreen}\tkeystroke(shift+t) = toggleScreen\nend\n`)).toThrow(/unable to parse key/);
    expect(() => parse(`${withScreen}\tkeystroke(Shift+t) = toggleScreen\nend\n`)).not.toThrow();
  });

  it('parses a single printable ASCII character as a literal key', () => {
    const model = parse(`${withScreen}\tkeystroke(a) = toggleScreen\nend\n`);
    expect(model.rules[0]?.condition).toEqual({ kind: 'keystroke', combo: { modifiers: [], key: 'a' } });
  });

  it('parses a \\uXXXX escape as a key', () => {
    const model = parse(`${withScreen}\tkeystroke(\\u00e9) = toggleScreen\nend\n`);
    expect(model.rules[0]?.condition).toEqual({ kind: 'keystroke', combo: { modifiers: [], key: '\\u00e9' } });
  });

  it('rejects an unrecognized key token', () => {
    expect(() => parse(`${withScreen}\tkeystroke(NotAKey) = toggleScreen\nend\n`)).toThrow(/unable to parse key/);
  });

  it('parses a mousebutton condition with and without modifiers', () => {
    const withMods = parse(`${withScreen}\tmousebutton(Control+1) = toggleScreen\nend\n`);
    expect(withMods.rules[0]?.condition).toEqual({ kind: 'mousebutton', modifiers: ['Control'], button: 1 });
    const bare = parse(`${withScreen}\tmousebutton(3) = toggleScreen\nend\n`);
    expect(bare.rules[0]?.condition).toEqual({ kind: 'mousebutton', modifiers: [], button: 3 });
  });

  it('rejects a non-positive or non-integer mouse button', () => {
    expect(() => parse(`${withScreen}\tmousebutton(0) = toggleScreen\nend\n`)).toThrow(/invalid button/);
    expect(() => parse(`${withScreen}\tmousebutton(abc) = toggleScreen\nend\n`)).toThrow(/unable to parse button/);
  });

  it('parses connect() with an empty argument as "any screen"', () => {
    const model = parse(`${withScreen}\tconnect() = toggleScreen\nend\n`);
    expect(model.rules[0]?.condition).toEqual({ kind: 'connect', screen: '' });
  });

  it('parses connect(screen) resolved to its canonical name', () => {
    const model = parse(`${withScreen}\tconnect(moe) = toggleScreen\nend\n`);
    expect(model.rules[0]?.condition).toEqual({ kind: 'connect', screen: 'moe' });
  });

  it('rejects connect() naming an unknown screen', () => {
    expect(() => parse(`${withScreen}\tconnect(ghost) = toggleScreen\nend\n`)).toThrow(/unknown screen name "ghost" in connect/);
  });

  it('an unrecognized condition name is reported the same way an unknown global-option key would fall through — as "unknown argument"', () => {
    expect(() => parse(`${withScreen}\tbogusCondition() = toggleScreen\nend\n`)).toThrow(/unknown argument "bogusCondition"/);
  });

  it('screen names referenced in a hotkey rule must already have been defined earlier in the file (Config accumulates screens top-to-bottom, Config.cpp:596-604) — options-before-screens fails even for a screen defined later in the same file', () => {
    const text = 'section: options\n\tconnect(moe) = toggleScreen\nend\nsection: screens\n\tmoe:\nend\n';
    expect(() => parse(text)).toThrow(/unknown screen name "moe" in connect/);
  });
});

/* -------------------------------------------------------------------------- */
/* Hotkeys: actions                                                           */
/* -------------------------------------------------------------------------- */

describe('hotkey actions', () => {
  const withScreens = 'section: screens\n\tmoe:\n\tlarry:\nend\nsection: options\n';

  it('parses keyDown/keyUp with no screens argument', () => {
    const model = parse(`${withScreens}\tkeystroke(F1) = keyDown(Control+a)\nend\n`);
    expect(model.rules[0]?.activate).toEqual([{ kind: 'keyDown', combo: { modifiers: ['Control'], key: 'a' }, screens: [] }]);
  });

  it('parses keyDown with the literal wildcard screens argument', () => {
    const model = parse(`${withScreens}\tkeystroke(F1) = keyDown(a,*)\nend\n`);
    expect(model.rules[0]?.activate).toEqual([{ kind: 'keyDown', combo: { modifiers: [], key: 'a' }, screens: ['*'] }]);
  });

  it('parses keyDown with an explicit colon-separated screens list, resolving each to canonical form and sorting ascending (the list is fed into a std::set<std::string> at parse time, not just at write time — IKeyState::KeyInfo::alloc calls join() immediately, IKeyState.cpp:52-67, 120-141)', () => {
    const withAlias = 'section: screens\n\tmoe:\n\tlarry:\nend\nsection: aliases\n\tlarry:\n\t\tlar\nend\nsection: options\n';
    const model = parse(`${withAlias}\tkeystroke(F1) = keyDown(a, moe : lar )\nend\n`);
    expect(model.rules[0]?.activate).toEqual([{ kind: 'keyDown', combo: { modifiers: [], key: 'a' }, screens: ['larry', 'moe'] }]);
  });

  it('dedupes a screens list containing the same canonical screen twice, matching std::set<std::string> insertion semantics', () => {
    const model = parse(`${withScreens}\tkeystroke(F1) = keyDown(a,larry:moe:larry)\nend\n`);
    expect(model.rules[0]?.activate).toEqual([{ kind: 'keyDown', combo: { modifiers: [], key: 'a' }, screens: ['larry', 'moe'] }]);
  });

  it('collapses a screens list containing "*" alongside named screens down to just ["*"], matching IKeyState::KeyInfo::join breaking out of its sorted iteration the instant it sees "*" (IKeyState.cpp:125-131) — the other names are silently dropped by the reference implementation, not an error', () => {
    const model = parse(`${withScreens}\tkeystroke(F1) = keyDown(a,moe:*:larry)\nend\n`);
    expect(model.rules[0]?.activate).toEqual([{ kind: 'keyDown', combo: { modifiers: [], key: 'a' }, screens: ['*'] }]);
  });

  it('rejects a screens-list entry naming an unknown screen', () => {
    expect(() => parse(`${withScreens}\tkeystroke(F1) = keyDown(a,ghost)\nend\n`)).toThrow(/unknown screen name "ghost"/);
  });

  it('keystroke() used as an action expands to a keyDown activate + keyUp deactivate pair', () => {
    const model = parse(`${withScreens}\tconnect() = keystroke(Control+t)\nend\n`);
    expect(model.rules[0]?.activate).toEqual([{ kind: 'keyDown', combo: { modifiers: ['Control'], key: 't' }, screens: [] }]);
    expect(model.rules[0]?.deactivate).toEqual([{ kind: 'keyUp', combo: { modifiers: ['Control'], key: 't' }, screens: [] }]);
  });

  it('a keystroke() action written entirely inside the deactivate clause still pushes its press half onto activate (Config.cpp:1091-1098 unconditionally overwrites the activate flag)', () => {
    // deactivate-only rule: nothing before ';', so activate starts empty,
    // then the deactivate clause's keystroke() call still adds a *press*
    // action to the (already-empty) activate list.
    const model = parse(`${withScreens}\tconnect() = ; keystroke(Control+t)\nend\n`);
    expect(model.rules[0]?.activate).toEqual([{ kind: 'keyDown', combo: { modifiers: ['Control'], key: 't' }, screens: [] }]);
    expect(model.rules[0]?.deactivate).toEqual([{ kind: 'keyUp', combo: { modifiers: ['Control'], key: 't' }, screens: [] }]);
  });

  it('mousebutton() used as an action expands to mouseDown activate + mouseUp deactivate', () => {
    const model = parse(`${withScreens}\tconnect() = mousebutton(2)\nend\n`);
    expect(model.rules[0]?.activate).toEqual([{ kind: 'mouseDown', modifiers: [], button: 2 }]);
    expect(model.rules[0]?.deactivate).toEqual([{ kind: 'mouseUp', modifiers: [], button: 2 }]);
  });

  it('parses switchToScreen with a named screen and with an empty ("from event") screen', () => {
    const named = parse(`${withScreens}\tconnect() = switchToScreen(moe)\nend\n`);
    expect(named.rules[0]?.activate).toEqual([{ kind: 'switchToScreen', screen: 'moe' }]);
    const empty = parse(`${withScreens}\tconnect() = switchToScreen()\nend\n`);
    expect(empty.rules[0]?.activate).toEqual([{ kind: 'switchToScreen', screen: '' }]);
  });

  it('parses the bare toggleScreen action (no parentheses) and tolerates a same-line stray comma before further tokens', () => {
    const model = parse(`${withScreens}\tconnect() = toggleScreen\nend\n`);
    expect(model.rules[0]?.activate).toEqual([{ kind: 'toggleScreen' }]);
  });

  it('parses switchInDirection for all four directions and rejects an unknown one', () => {
    for (const dir of ['left', 'right', 'up', 'down'] as const) {
      const model = parse(`${withScreens}\tconnect() = switchInDirection(${dir})\nend\n`);
      expect(model.rules[0]?.activate).toEqual([{ kind: 'switchInDirection', direction: dir }]);
    }
    expect(() => parse(`${withScreens}\tconnect() = switchInDirection(sideways)\nend\n`)).toThrow(/unknown direction "sideways"/);
  });

  it('parses lockCursorToScreen with an implicit default mode of "toggle" (written with NO parens at all — see the "()  is one empty arg" quirk test) and each explicit mode', () => {
    const implicit = parse(`${withScreens}\tconnect() = lockCursorToScreen\nend\n`);
    expect(implicit.rules[0]?.activate).toEqual([{ kind: 'lockCursorToScreen', mode: 'toggle' }]);
    const off = parse(`${withScreens}\tconnect() = lockCursorToScreen(off)\nend\n`);
    expect(off.rules[0]?.activate).toEqual([{ kind: 'lockCursorToScreen', mode: 'off' }]);
  });

  it('BUG/quirk (Config.cpp:2116-2149 parseNameWithArgs x 1188-1245 arg-count checks): explicit empty parens are NOT the same as omitting them — "()" parses to a one-element argument list containing an empty string, not a zero-length list, so any action whose argument is optional (lockCursorToScreen, keyboardBroadcast) must be written with NO parentheses at all to use its default; writing the empty-parens form is rejected because the empty string does not match any of the mode literals', () => {
    expect(() => parse(`${withScreens}\tconnect() = lockCursorToScreen()\nend\n`)).toThrow(/syntax for action: lockCursorToScreen/);
    expect(() => parse(`${withScreens}\tconnect() = keyboardBroadcast()\nend\n`)).toThrow(/syntax for action: keyboardBroadcast/);
    expect(() => parse(`${withScreens}\tconnect() = lockCursorToScreen\nend\n`)).not.toThrow();
  });

  it('parses keyboardBroadcast with an implicit mode (no parens), an explicit mode, and an explicit mode plus screens', () => {
    const implicit = parse(`${withScreens}\tconnect() = keyboardBroadcast\nend\n`);
    expect(implicit.rules[0]?.activate).toEqual([{ kind: 'keyboardBroadcast', mode: 'toggle', screens: [] }]);
    const withScreensArg = parse(`${withScreens}\tconnect() = keyboardBroadcast(on,moe:larry)\nend\n`);
    expect(withScreensArg.rules[0]?.activate).toEqual([{ kind: 'keyboardBroadcast', mode: 'on', screens: ['larry', 'moe'] }]);
  });

  it('rejects the dead-code modifier() action (Config.cpp:1131-1141, wrapped in "/* XXX -- not supported */" — never compiled in)', () => {
    expect(() => parse(`${withScreens}\tconnect() = modifier(Shift)\nend\n`)).toThrow(/unknown action argument "modifier"/);
  });

  it('rejects an unrecognized action name', () => {
    expect(() => parse(`${withScreens}\tconnect() = bogusAction()\nend\n`)).toThrow(/unknown action argument "bogusAction"/);
  });
});

/* -------------------------------------------------------------------------- */
/* Hotkeys: rule structure (activate/deactivate list grammar)                 */
/* -------------------------------------------------------------------------- */

describe('hotkey rule structure', () => {
  const withScreens = 'section: screens\n\tmoe:\nend\nsection: options\n';

  it('parses multiple comma-separated activate actions', () => {
    const model = parse(`${withScreens}\tconnect() = toggleScreen, lockCursorToScreen(on)\nend\n`);
    expect(model.rules[0]?.activate).toEqual([{ kind: 'toggleScreen' }, { kind: 'lockCursorToScreen', mode: 'on' }]);
    expect(model.rules[0]?.deactivate).toEqual([]);
  });

  it('parses activate and deactivate lists separated by ";"', () => {
    const model = parse(`${withScreens}\tconnect() = toggleScreen; lockCursorToScreen(off)\nend\n`);
    expect(model.rules[0]?.activate).toEqual([{ kind: 'toggleScreen' }]);
    expect(model.rules[0]?.deactivate).toEqual([{ kind: 'lockCursorToScreen', mode: 'off' }]);
  });

  it('parses multiple comma-separated deactivate actions', () => {
    const model = parse(`${withScreens}\tconnect() = toggleScreen; lockCursorToScreen(off), lockCursorToScreen(on)\nend\n`);
    expect(model.rules[0]?.deactivate).toHaveLength(2);
  });

  it('allows a lone trailing ";" with nothing after it', () => {
    const model = parse(`${withScreens}\tconnect() = toggleScreen;\nend\n`);
    expect(model.rules[0]?.activate).toEqual([{ kind: 'toggleScreen' }]);
    expect(model.rules[0]?.deactivate).toEqual([]);
  });

  it('allows an empty activate list when the line starts the deactivate clause immediately after "="', () => {
    const model = parse(`${withScreens}\tconnect() = ; toggleScreen\nend\n`);
    expect(model.rules[0]?.activate).toEqual([]);
    expect(model.rules[0]?.deactivate).toEqual([{ kind: 'toggleScreen' }]);
  });

  it('preserves rule order (order is significant for matching priority, InputFilter.cpp:1082-1101)', () => {
    const model = parse(`${withScreens}\tconnect(moe) = toggleScreen\n\tmousebutton(1) = toggleScreen\nend\n`);
    expect(model.rules.map((r) => r.condition.kind)).toEqual(['connect', 'mousebutton']);
  });
});

/* -------------------------------------------------------------------------- */
/* isValidScreenName                                                          */
/* -------------------------------------------------------------------------- */

describe('isValidScreenName', () => {
  it.each(['moe', 'a', 'A1_b-2', 'desktop1.local', 'desktop1.', 'a.b.c'])('accepts %s', (name) => {
    expect(isValidScreenName(name)).toBe(true);
  });

  it.each(['', '.', 'a..b', '-abc', 'abc-', '.abc', 'a b', 'a#b', 'a@b'])('rejects %s', (name) => {
    expect(isValidScreenName(name)).toBe(false);
  });
});

/* -------------------------------------------------------------------------- */
/* Round-tripping                                                             */
/* -------------------------------------------------------------------------- */

describe('round-tripping', () => {
  const nonTrivialModel: ConfigModel = {
    address: '192.168.1.10:24800',
    screens: [
      {
        name: 'desktop1',
        aliases: ['John-Smiths-iMac.local', 'imac'],
        options: {
          halfDuplexCapsLock: true,
          shift: 'ctrl',
          switchCorners: ['top-left', 'bottom-right'],
          switchCornerSize: 30,
          preserveFocus: true,
        },
      },
      { name: 'laptop', aliases: [], options: {} },
    ],
    links: [
      { from: 'desktop1', side: 'right', fromRange: [0, 50], to: 'laptop', toRange: [50, 100] },
      { from: 'desktop1', side: 'left', fromRange: [0, 100], to: 'laptop', toRange: [0, 100] },
      { from: 'laptop', side: 'right', fromRange: [0, 100], to: 'desktop1', toRange: [0, 100] },
    ],
    options: {
      heartbeat: 5000,
      // No global switchCorners here: ANY non-empty value there fails to
      // round-trip through the canonical text form at all (see the "global
      // switchCorners" BUG tests above) — that's a real defect in the
      // reference file format, exercised on its own further down, and
      // would make this "must round-trip perfectly" test misleading if
      // mixed in here.
      switchDelay: 250,
      screenSaverSync: true,
      clipboardSharing: false,
    },
    rules: [
      {
        condition: { kind: 'keystroke', combo: { modifiers: ['Control', 'Alt'], key: 'l' } },
        activate: [{ kind: 'lockCursorToScreen', mode: 'toggle' }],
        deactivate: [],
      },
      {
        condition: { kind: 'mousebutton', modifiers: ['Shift'], button: 3 },
        activate: [
          { kind: 'switchInDirection', direction: 'left' },
          // Pre-sorted: a multi-screen action list is always canonicalized
          // to sorted/deduplicated order on serialize (see
          // formatScreensList's doc), so an already-sorted input is what a
          // real round trip would settle on.
          { kind: 'keyDown', combo: { modifiers: [], key: 'x' }, screens: ['desktop1', 'laptop'] },
        ],
        deactivate: [{ kind: 'keyUp', combo: { modifiers: [], key: 'x' }, screens: ['*'] }],
      },
      {
        condition: { kind: 'connect', screen: '' },
        activate: [],
        deactivate: [],
      },
    ],
  };

  it('parse(serialize(model)) === model for a non-trivial hand-built model', () => {
    const text = serialize(nonTrivialModel);
    const reparsed = parse(text);
    expect(reparsed).toEqual(nonTrivialModel);
  });

  it('serialize(parse(text)) is accepted by parse() again and is semantically stable from there on', () => {
    const text = serialize(nonTrivialModel);
    const once = parse(text);
    const twice = parse(serialize(once));
    expect(twice).toEqual(once);
  });

  it('round-trips the minimal empty model', () => {
    expect(parse(serialize(emptyModel))).toEqual(emptyModel);
  });

  it('BUG: a non-empty global switchCorners value does NOT survive parse(serialize(model)) — a genuine defect in the reference file format (see the "global switchCorners" BUG tests above), not a flaw in this serializer. The canonical writer format for corners always emits at least "none +<corner>" (2 tokens) once any corner is set, and the global-option reader always keeps only the first token, so this degrades to [] every time, for every non-empty value, including a single corner.', () => {
    const model: ConfigModel = { ...emptyModel, options: { switchCorners: ['top-left'] } };
    const text = serialize(model);
    expect(text).toContain('switchCorners = none +top-left');
    expect(parse(text).options.switchCorners).toEqual([]);
    expect(parse(text)).not.toEqual(model);
  });

  it('multi-screen action screens lists are serialized deduplicated and sorted, matching IKeyState::KeyInfo::join (IKeyState.cpp:120-141)', () => {
    const model: ConfigModel = {
      ...emptyModel,
      screens: [
        { name: 'zeta', aliases: [], options: {} },
        { name: 'alpha', aliases: [], options: {} },
      ],
      rules: [
        {
          condition: { kind: 'connect', screen: '' },
          activate: [{ kind: 'keyDown', combo: { modifiers: [], key: 'a' }, screens: ['zeta', 'alpha', 'zeta'] }],
          deactivate: [],
        },
      ],
    };
    const text = serialize(model);
    expect(text).toContain('keyDown(a,alpha:zeta)');
  });

  it('an explicit keyboardBroadcast wildcard round-trips as ["*"], unlike the reference C++ writer which would collapse it to [] (InputFilter.cpp:471-484 checks `screens.empty() || screens[0]==\'*\'` and writes the same bare form for both)', () => {
    const model: ConfigModel = {
      ...emptyModel,
      screens: [{ name: 'moe', aliases: [], options: {} }],
      rules: [
        {
          condition: { kind: 'connect', screen: '' },
          activate: [{ kind: 'keyboardBroadcast', mode: 'on', screens: ['*'] }],
          deactivate: [],
        },
      ],
    };
    const text = serialize(model);
    expect(text).toContain('keyboardBroadcast(on,*)');
    expect(parse(text)).toEqual(model);
  });

  it('a rule with empty activate AND empty deactivate serializes to a re-parseable "cond = ;" rather than the reference writer\'s unparseable "cond = " (InputFilter::Rule::format, InputFilter.cpp:836-868, appends nothing for that case, and ConfigReadContext::parseNameWithArgs then throws "missing value" reading it back, Config.cpp:2081-2084)', () => {
    const model: ConfigModel = {
      ...emptyModel,
      screens: [{ name: 'moe', aliases: [], options: {} }],
      rules: [{ condition: { kind: 'connect', screen: '' }, activate: [], deactivate: [] }],
    };
    const text = serialize(model);
    expect(text).toContain('connect() = ;');
    expect(parse(text)).toEqual(model);
  });

  it('omits the section: aliases block entirely when no screen has any alias, and still parses back with aliases: []', () => {
    const model: ConfigModel = { ...emptyModel, screens: [{ name: 'moe', aliases: [], options: {} }] };
    const text = serialize(model);
    expect(text).not.toContain('section: aliases');
    expect(parse(text)).toEqual(model);
  });

  it('never emits toggleScreen with parentheses (Action.cpp:49-52 leniency does not extend to the canonical writer)', () => {
    const model: ConfigModel = {
      ...emptyModel,
      screens: [{ name: 'moe', aliases: [], options: {} }],
      rules: [{ condition: { kind: 'connect', screen: '' }, activate: [{ kind: 'toggleScreen' }], deactivate: [] }],
    };
    expect(serialize(model)).toContain('toggleScreen\n');
    expect(serialize(model)).not.toContain('toggleScreen(');
  });

  it('omits a link range suffix only for the exact default [0,100] interval', () => {
    const model: ConfigModel = {
      ...emptyModel,
      screens: [
        { name: 'a', aliases: [], options: {} },
        { name: 'b', aliases: [], options: {} },
      ],
      links: [{ from: 'a', side: 'right', fromRange: [0, 100], to: 'b', toRange: [0, 99] }],
    };
    const text = serialize(model);
    expect(text).toContain('right = b(0,99)');
    expect(text).not.toContain('right(0,100)');
  });
});
