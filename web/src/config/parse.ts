/*
 * Open-Source-KVM -- browser console
 *
 * barrier.conf text -> ConfigModel.
 *
 * This is a line-by-line port of ConfigReadContext/Config's readSection*
 * methods in src/lib/server/Config.cpp. It intentionally follows the C++
 * control flow closely (including its ordering quirks) rather than
 * re-deriving a "cleaner" grammar, because the whole point of this module
 * is to accept exactly what `barriers`/`barrierc` accept and reject exactly
 * what they reject. Every deviation from a literal line-for-line port is
 * called out in a comment with the C++ line(s) it replaces.
 */

import { MODIFIER_NAMES, KEY_NAMES } from './keytab.js';
import {
  ConfigParseError,
  type Action,
  type Condition,
  type ConfigModel,
  type Corner,
  type GlobalOptions,
  type KeyCombo,
  type LinkModel,
  type LinkSide,
  type ModifierRemap,
  type ModifierToken,
  type Rule,
  type ScreenModel,
  type ScreenOptions,
} from './model.js';

/* -------------------------------------------------------------------------- */
/* std::string::find_first_of / find_first_not_of / find_last_not_of ports    */
/* -------------------------------------------------------------------------- */

function firstOf(s: string, chars: string, from: number): number {
  for (let i = from; i < s.length; i++) {
    if (chars.includes(s[i] as string)) return i;
  }
  return -1;
}

function firstNotOf(s: string, chars: string, from: number): number {
  for (let i = from; i < s.length; i++) {
    if (!chars.includes(s[i] as string)) return i;
  }
  return -1;
}

function lastNotOf(s: string, chars: string, from: number): number {
  for (let i = Math.min(from, s.length - 1); i >= 0; i--) {
    if (!chars.includes(s[i] as string)) return i;
  }
  return -1;
}

function trimSpacesTabs(s: string): string {
  const a = firstNotOf(s, ' \t', 0);
  if (a === -1) return '';
  const b = lastNotOf(s, ' \t', s.length - 1);
  return s.slice(a, b + 1);
}

/* -------------------------------------------------------------------------- */
/* ReadContext: readLine() port of ConfigReadContext::readLine, Config.cpp:1858-1902 */
/* -------------------------------------------------------------------------- */

/** isgraph() under the C locale: printable, non-space ASCII (0x21..0x7e). */
function isGraphChar(ch: string): boolean {
  const c = ch.charCodeAt(0);
  return c >= 0x21 && c <= 0x7e;
}

class ReadContext {
  private readonly rawLines: string[];
  private idx = 0;
  private lineNo = 0;

  constructor(text: string) {
    // std::getline splits on '\n' only; a trailing '\r' from CRLF input is
    // then stripped by the trailing-whitespace trim below (" \r\t",
    // Config.cpp:1873), so splitting on any of \r\n/\r/\n up front is
    // behaviourally equivalent and simpler.
    this.rawLines = text.split(/\r\n|\r|\n/);
  }

  /** Current line number for error reporting outside readLine (mirrors getLineNumber(), Config.cpp:1898-1902). */
  currentLine(): number {
    return this.lineNo;
  }

  /** Returns the next non-blank, comment-stripped, validated line, or null at EOF. */
  readLine(): { text: string; lineNumber: number } | null {
    while (this.idx < this.rawLines.length) {
      this.lineNo++;
      let line = this.rawLines[this.idx++] as string;

      const leadStrip = firstNotOf(line, ' \t', 0);
      line = leadStrip === -1 ? '' : line.slice(leadStrip);

      const hash = line.indexOf('#');
      if (hash !== -1) line = line.slice(0, hash);

      const lastKeep = lastNotOf(line, ' \r\t', line.length - 1);
      line = lastKeep === -1 ? '' : line.slice(0, lastKeep + 1);

      if (line.length === 0) continue;

      for (let i = 0; i < line.length; i++) {
        const ch = line[i] as string;
        if (!isGraphChar(ch) && ch !== ' ' && ch !== '\t') {
          const code = ch.charCodeAt(0);
          throw new ConfigParseError(this.lineNo, `invalid character 0x${code.toString(16)}`);
        }
      }

      return { text: line, lineNumber: this.lineNo };
    }
    return null;
  }
}

/* -------------------------------------------------------------------------- */
/* parseNameWithArgs, port of ConfigReadContext::parseNameWithArgs, Config.cpp:2076-2178 */
/* -------------------------------------------------------------------------- */

interface NameWithArgs {
  name: string;
  args: string[];
  index: number;
}

function parseNameWithArgs(type: string, line: string, delim: string, index: number, lineNumber: number): NameWithArgs {
  let i = firstNotOf(line, ' \t', index);
  if (i === -1) {
    throw new ConfigParseError(lineNumber, `missing ${type}`);
  }

  let j = firstOf(line, ' \t(' + delim, i);
  if (j === -1) j = line.length;
  const name = line.slice(i, j);
  const args: string[] = [];

  const needDelim = delim.length > 0 && !delim.includes('\n');

  i = firstNotOf(line, ' \t', j);
  if (i === -1) {
    if (needDelim) throw new ConfigParseError(lineNumber, `missing ${delim[0] as string}`);
    return { name, args, index: line.length };
  }
  if (line[i] !== '(') {
    return { name, args, index: i };
  }

  i++; // eat '('
  let k = firstOf(line, ',)', i);
  while (k !== -1) {
    let arg = line.slice(i, k);
    i = k;
    arg = trimSpacesTabs(arg);
    args.push(arg);

    if (line[i] === ')') break;

    i++; // eat ','
    k = firstOf(line, ',)', i);
  }

  if (k === -1) {
    throw new ConfigParseError(lineNumber, 'missing )');
  }
  i++; // eat ')'

  let m = firstNotOf(line, ' \t', i);
  if (m === -1 && needDelim) {
    throw new ConfigParseError(lineNumber, `missing ${delim[0] as string}`);
  }
  if (needDelim && m !== -1 && !delim.includes(line[m] as string)) {
    throw new ConfigParseError(lineNumber, `expected ${delim[0] as string}`);
  }
  if (m === -1) m = line.length;

  return { name, args, index: m };
}

/* -------------------------------------------------------------------------- */
/* Scalar value parsers, ports of the ConfigReadContext::parse* helpers       */
/* -------------------------------------------------------------------------- */

/** Config.cpp:1910-1919: case-insensitive "true"/"false", nothing else. */
function parseBooleanStrict(arg: string, lineNumber: number): boolean {
  if (arg.toLowerCase() === 'true') return true;
  if (arg.toLowerCase() === 'false') return false;
  throw new ConfigParseError(lineNumber, `invalid boolean argument "${arg}"`);
}

/** Config.cpp:1921-1936: strtol base 10, full string must be consumed, must fit in a signed 32-bit value. */
function parseIntStrict(arg: string, lineNumber: number): number {
  if (!/^[+-]?\d+$/.test(arg)) {
    throw new ConfigParseError(lineNumber, `invalid integer argument "${arg}"`);
  }
  const value = Number(arg);
  if (!Number.isSafeInteger(value) || value < -2147483648 || value > 2147483647) {
    throw new ConfigParseError(lineNumber, `integer argument "${arg}" out of range`);
  }
  return value;
}

const MODIFIER_REMAP_VALUES: ReadonlySet<ModifierRemap> = new Set(['shift', 'ctrl', 'alt', 'altgr', 'meta', 'super', 'none']);

/** Config.cpp:1938-1962: case-insensitive match against shift/ctrl/alt/altgr/meta/super/none. */
function parseModifierRemap(arg: string, lineNumber: number): ModifierRemap {
  const lower = arg.toLowerCase() as ModifierRemap;
  if (MODIFIER_REMAP_VALUES.has(lower)) return lower;
  throw new ConfigParseError(lineNumber, `invalid argument "${arg}"`);
}

/** Config.cpp:1964-1997: single corner-or-edge-or-none/all token, case-insensitive. Expanded to the 2 underlying corners for an edge name. */
function parseCornerToken(arg: string, lineNumber: number): ReadonlySet<Corner> {
  switch (arg.toLowerCase()) {
    case 'left':
      return new Set<Corner>(['top-left', 'bottom-left']);
    case 'right':
      return new Set<Corner>(['top-right', 'bottom-right']);
    case 'top':
      return new Set<Corner>(['top-left', 'top-right']);
    case 'bottom':
      return new Set<Corner>(['bottom-left', 'bottom-right']);
    case 'top-left':
      return new Set<Corner>(['top-left']);
    case 'top-right':
      return new Set<Corner>(['top-right']);
    case 'bottom-left':
      return new Set<Corner>(['bottom-left']);
    case 'bottom-right':
      return new Set<Corner>(['bottom-right']);
    case 'none':
      return new Set<Corner>();
    case 'all':
      return new Set<Corner>(['top-left', 'top-right', 'bottom-left', 'bottom-right']);
    default:
      throw new ConfigParseError(lineNumber, `invalid argument "${arg}"`);
  }
}

/**
 * Config.cpp:1999-2045: `corner (('+'|'-') corner)*`, whitespace-separated,
 * starting value is the bare first token (no leading operator).
 */
function parseCorners(value: string, lineNumber: number): readonly Corner[] {
  let i = firstNotOf(value, ' \t', 0);
  if (i === -1) throw new ConfigParseError(lineNumber, 'missing corner argument');
  let j = firstOf(value, ' \t', i);
  if (j === -1) j = value.length;

  const corners = new Set<Corner>(parseCornerToken(value.slice(i, j), lineNumber));

  i = firstNotOf(value, ' \t', j);
  while (i !== -1) {
    const op = value[i] as string;
    let add: boolean;
    if (op === '-') add = false;
    else if (op === '+') add = true;
    else throw new ConfigParseError(lineNumber, `invalid corner operator "${op}"`);

    i = firstNotOf(value, ' \t', i + 1);
    j = i === -1 ? -1 : firstOf(value, ' \t', i);
    if (i === -1) throw new ConfigParseError(lineNumber, 'missing corner argument');
    if (j === -1) j = value.length;

    const token = parseCornerToken(value.slice(i, j), lineNumber);
    if (add) {
      for (const c of token) corners.add(c);
    } else {
      for (const c of token) corners.delete(c);
    }
    i = firstNotOf(value, ' \t', j);
  }

  // Fixed emission order regardless of the order corners were added/removed.
  return (['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const).filter((c) => corners.has(c));
}

/** strtod-equivalent: JS Number() is more permissive (hex, leading '.', etc. aside) than C's strtod in edge cases we don't need; this regex covers ordinary decimal/scientific forms, which is everything a percentage needs. */
function parseFloatStrict(arg: string): number | null {
  if (!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(arg)) return null;
  return Number(arg);
}

/** Config.cpp:2047-2074: 0 args -> whole edge; else exactly 2 numeric args in [0,100] with start < end. Returned as integer percentages (this model's unit, see model.ts LinkModel doc). */
function parseInterval(args: readonly string[], lineNumber: number): readonly [number, number] {
  if (args.length === 0) return [0, 100];

  const bad = (): never => {
    throw new ConfigParseError(lineNumber, `invalid interval "(${args.join(',')})"`);
  };
  if (args.length !== 2 || args[0] === '' || args[1] === '') return bad();

  const start = parseFloatStrict(args[0] as string);
  const end = parseFloatStrict(args[1] as string);
  if (start === null || end === null) return bad();
  if (start < 0 || start > 100 || end < 0 || end > 100 || start >= end) return bad();

  return [start, end];
}

/* -------------------------------------------------------------------------- */
/* Screen name grammar, port of Config::isValidScreenName, Config.cpp:343-398 */
/* -------------------------------------------------------------------------- */

function isAlnumOrUnderscore(ch: string): boolean {
  return /^[A-Za-z0-9_]$/.test(ch);
}

function isNameChar(ch: string): boolean {
  return /^[A-Za-z0-9_-]$/.test(ch);
}

/**
 * name      ::= [_A-Za-z0-9] | [_A-Za-z0-9][-_A-Za-z0-9]*[_A-Za-z0-9]
 * domain    ::= . name
 * validname ::= name domain*
 * plus a trailing '.' is tolerated (Config.cpp:349-350, 360-363: "because
 * many OS X users have so misconfigured their systems").
 */
export function isValidScreenName(name: string): boolean {
  if (name.length === 0) return false;

  let b = 0;
  for (;;) {
    if (b === name.length) break; // trailing '.' accepted

    let e = name.indexOf('.', b);
    if (e === -1) e = name.length;

    if (e - b < 1) return false;
    if (!isAlnumOrUnderscore(name[b] as string) || !isAlnumOrUnderscore(name[e - 1] as string)) return false;
    for (let i = b; i < e; i++) {
      if (!isNameChar(name[i] as string)) return false;
    }

    if (e === name.length) break;
    b = e + 1;
  }
  return true;
}

/* -------------------------------------------------------------------------- */
/* Keystroke / mouse combo grammar, port of KeyMap::parseModifiers/parseKey   */
/* and ConfigReadContext::parseKeystroke/parseMouse                          */
/* -------------------------------------------------------------------------- */

/**
 * KeyMap.cpp:1223-1268. Consumes leading `modifier+` components (exact
 * case-sensitive match against MODIFIER_NAMES, no duplicates, each must be
 * followed by another modifier or the end of the modifier run); the first
 * component that ISN'T a known modifier name ends the run and becomes the
 * start of the key/button remainder text (which is NOT further trimmed
 * here — the C++ side leaves it exactly as sliced, KeyMap.cpp:1213).
 */
function parseModifiersAndRemainder(input: string, lineNumber: number, errorContext: 'key modifiers' | 'button modifiers'): { modifiers: ModifierToken[]; remainder: string } {
  const modifiers: ModifierToken[] = [];
  let tb = firstNotOf(input, ' \t', 0);
  while (tb !== -1) {
    let te = firstOf(input, ' \t+', tb);
    if (te === -1) te = input.length;
    const c = input.slice(tb, te);
    if (c === '') {
      throw new ConfigParseError(lineNumber, `unable to parse ${errorContext}`);
    }

    if (MODIFIER_NAMES.has(c)) {
      const mod = c as ModifierToken;
      if (modifiers.includes(mod)) {
        throw new ConfigParseError(lineNumber, `unable to parse ${errorContext}`);
      }
      modifiers.push(mod);
    } else {
      return { modifiers, remainder: input.slice(tb) };
    }

    tb = firstNotOf(input, ' \t', te);
    if (tb !== -1) {
      if (input[tb] !== '+') {
        throw new ConfigParseError(lineNumber, `unable to parse ${errorContext}`);
      }
      tb = firstNotOf(input, ' \t', tb + 1);
    }
  }
  return { modifiers, remainder: '' };
}

/** KeyMap::parseKey, KeyMap.cpp:1188-1213. */
function parseKeyToken(text: string, lineNumber: number): string {
  if (text === '') return ''; // kKeyNone — legal for a modifiers-only keystroke.
  if (KEY_NAMES.has(text)) return text;
  if (text.length === 1 && isGraphChar(text)) return text;
  if (/^\\u[0-9a-fA-F]{4}$/.test(text)) return text.toLowerCase();
  throw new ConfigParseError(lineNumber, 'unable to parse key');
}

/** ConfigReadContext::parseKeystroke, Config.cpp:2180-2205. */
function parseKeystroke(text: string, lineNumber: number): KeyCombo {
  const { modifiers, remainder } = parseModifiersAndRemainder(text, lineNumber, 'key modifiers');
  const key = parseKeyToken(remainder, lineNumber);
  if (key === '' && modifiers.length === 0) {
    throw new ConfigParseError(lineNumber, 'missing key and/or modifiers in keystroke');
  }
  return { modifiers, key };
}

/** ConfigReadContext::parseMouse, Config.cpp:2207-2227. */
function parseMouseButton(text: string, lineNumber: number): { modifiers: ModifierToken[]; button: number } {
  const { modifiers, remainder } = parseModifiersAndRemainder(text, lineNumber, 'button modifiers');
  if (!/^\d+$/.test(remainder)) {
    throw new ConfigParseError(lineNumber, 'unable to parse button');
  }
  const button = Number(remainder);
  if (remainder === '' || button <= 0) {
    throw new ConfigParseError(lineNumber, 'invalid button');
  }
  return { modifiers, button };
}

/* -------------------------------------------------------------------------- */
/* Builder: the shared, in-order screen/alias registry                        */
/* -------------------------------------------------------------------------- */

/**
 * Config accumulates screens/aliases/links/options/rules incrementally as
 * it reads sections top to bottom (Config::read just keeps calling
 * readSection on one growing Config, Config.cpp:596-604) — so whether a
 * screen name is resolvable inside a hotkey action, a link, or an alias
 * body depends on whether an earlier `section: screens`/`section: aliases`
 * block already defined it, NOT on the file's final screen list. This
 * class is that same growing, order-sensitive state.
 */
class Builder {
  private readonly screens = new Map<string, ScreenModel>(); // key: lowercase canonical name
  private readonly nameToCanonical = new Map<string, string>(); // key: lowercase name/alias -> actual-case canonical name
  readonly screenOrder: string[] = []; // lowercase canonical names, insertion order
  readonly links: LinkModel[] = [];
  private readonly edges = new Map<string, Array<{ side: LinkSide; start: number; end: number }>>(); // key: lowercase canonical screen
  address: string | null = null;
  readonly globalOptions: GlobalOptions = {};
  readonly rules: Rule[] = [];

  isScreen(name: string): boolean {
    return this.nameToCanonical.has(name.toLowerCase());
  }

  /** Config::getCanonicalName, Config.cpp:437-446: empty string ("not found") becomes undefined here. */
  getCanonicalName(name: string): string | undefined {
    return this.nameToCanonical.get(name.toLowerCase());
  }

  /** Config::isCanonicalName, Config.cpp:430-435. */
  isCanonicalName(name: string): boolean {
    if (name === '') return false;
    return this.getCanonicalName(name)?.toLowerCase() === name.toLowerCase();
  }

  /** Config::addScreen, Config.cpp:50-65. */
  addScreen(name: string): boolean {
    if (this.nameToCanonical.has(name.toLowerCase())) return false;
    this.nameToCanonical.set(name.toLowerCase(), name);
    this.screens.set(name.toLowerCase(), { name, aliases: [], options: {} });
    this.screenOrder.push(name.toLowerCase());
    return true;
  }

  screen(canonicalLower: string): ScreenModel {
    const s = this.screens.get(canonicalLower);
    if (!s) throw new Error(`internal error: unknown canonical screen "${canonicalLower}"`);
    return s;
  }

  /** Config::addAlias, Config.cpp:149-165. */
  addAlias(canonical: string, alias: string): boolean {
    if (this.nameToCanonical.has(alias.toLowerCase())) return false;
    this.nameToCanonical.set(alias.toLowerCase(), canonical);
    const s = this.screen(canonical.toLowerCase());
    s.aliases = [...s.aliases, alias];
    return true;
  }

  setScreenOption<K extends keyof ScreenOptions>(canonicalLower: string, key: K, value: ScreenOptions[K]): void {
    // Config::addOption -> ScreenOptions::insert: first occurrence wins,
    // later duplicates of the same key are silently ignored (Config.cpp:277-297;
    // std::map::insert never overwrites an existing key). See quirk notes
    // in test/config.test.ts.
    const opts = this.screen(canonicalLower).options;
    if (opts[key] === undefined) opts[key] = value;
  }

  setGlobalOption<K extends keyof GlobalOptions>(key: K, value: GlobalOptions[K]): void {
    if (this.globalOptions[key] === undefined) this.globalOptions[key] = value;
  }

  /**
   * Config::connect via Cell::add, Config.cpp:221-237, 1582-1594,
   * 1652-1664. Overlap is checked only against other links already
   * registered for the same (screen, side) pair — an exact interval match
   * silently replaces the prior entry (Cell::hasEdge short-circuits the
   * overlap rejection) rather than erroring, matching Cell::add's
   * `!hasEdge(src) && overlaps(src)` guard.
   */
  connect(fromLower: string, side: LinkSide, fromRange: readonly [number, number], to: string, toRange: readonly [number, number], lineNumber: number): void {
    const list = this.edges.get(fromLower) ?? [];
    this.edges.set(fromLower, list);

    const overlaps = (a: { start: number; end: number }, b: { start: number; end: number }): boolean =>
      (a.start >= b.start && a.start < b.end) ||
      (a.end > b.start && a.end <= b.end) ||
      (b.start >= a.start && b.start < a.end) ||
      (b.end > a.start && b.end <= a.end);

    const candidate = { side, start: fromRange[0], end: fromRange[1] };
    const exactIdx = list.findIndex((e) => e.side === side && e.start === candidate.start && e.end === candidate.end);
    if (exactIdx === -1) {
      for (const e of list) {
        if (e.side === side && overlaps(e, candidate)) {
          throw new ConfigParseError(lineNumber, 'overlapping range');
        }
      }
      list.push(candidate);
    }

    const canonicalFrom = this.nameToCanonical.get(fromLower) as string;
    const existingLinkIdx = this.links.findIndex(
      (l) => l.from.toLowerCase() === fromLower && l.side === side && l.fromRange[0] === fromRange[0] && l.fromRange[1] === fromRange[1],
    );
    const link: LinkModel = { from: canonicalFrom, side, fromRange, to, toRange };
    if (existingLinkIdx === -1) this.links.push(link);
    else this.links[existingLinkIdx] = link;
  }

  /**
   * Config::parseScreens, Config.cpp:1254-1289, feeding a `std::set<std::string>`
   * (ordinary, case-sensitive comparator). The set — not the raw token order —
   * is what's actually stored: every caller immediately hands this set to
   * IKeyState::KeyInfo::alloc(...,screens), which calls
   * IKeyState::KeyInfo::join (IKeyState.cpp:120-141) right there at parse
   * time, before the config is ever re-serialized. join() sorts ascending by
   * plain string comparison AND — because it iterates the sorted set and
   * `break`s the instant it sees "*" — collapses the whole list down to just
   * `["*"]` if a literal `*` token appears anywhere in it, silently dropping
   * every other screen name. So this must dedupe/sort/collapse here, not
   * defer it to serialize.ts, or parse() would produce a model no real
   * `Config` object could ever actually hold.
   */
  parseScreensArg(s: string, lineNumber: number): string[] {
    const screens = new Set<string>();
    let i = 0;
    while (i < s.length) {
      let j = s.indexOf(':', i);
      if (j === -1) j = s.length;

      let rawName = '';
      const start = firstNotOf(s, ' \t', i);
      if (start !== -1 && start < j) {
        const end = lastNotOf(s, ' \t', j - 1);
        rawName = s.slice(start, end + 1);
      }

      if (rawName === '*') {
        screens.add('*');
      } else if (rawName !== '') {
        const canonical = this.getCanonicalName(rawName);
        if (canonical === undefined) {
          throw new ConfigParseError(lineNumber, `unknown screen name "${rawName}"`);
        }
        screens.add(canonical);
      }

      i = j + 1;
    }
    if (screens.has('*')) return ['*'];
    return [...screens].sort();
  }

  toModel(): ConfigModel {
    return {
      address: this.address,
      screens: this.screenOrder.map((k) => this.screens.get(k) as ScreenModel),
      links: this.links,
      options: this.globalOptions,
      rules: this.rules,
    };
  }
}

/* -------------------------------------------------------------------------- */
/* section: screens — Config::readSectionScreens, Config.cpp:801-910          */
/* -------------------------------------------------------------------------- */

const SCREEN_BOOL_KEYS: ReadonlySet<keyof ScreenOptions> = new Set(['halfDuplexCapsLock', 'halfDuplexNumLock', 'halfDuplexScrollLock', 'xtestIsXineramaUnaware', 'preserveFocus']);
const SCREEN_MODIFIER_KEYS: ReadonlySet<keyof ScreenOptions> = new Set(['shift', 'ctrl', 'alt', 'altgr', 'meta', 'super']);

function readSectionScreens(ctx: ReadContext, b: Builder): void {
  let current: string | null = null; // lowercase canonical name of the screen currently being defined
  for (;;) {
    const ln = ctx.readLine();
    if (!ln) throw new ConfigParseError(ctx.currentLine(), 'unexpected end of screens section');
    const { text: line, lineNumber } = ln;
    if (line === 'end') return;

    if (line[line.length - 1] === ':') {
      const name = line.slice(0, -1);
      if (!isValidScreenName(name)) {
        throw new ConfigParseError(lineNumber, `invalid screen name "${name}"`);
      }
      if (!b.addScreen(name)) {
        throw new ConfigParseError(lineNumber, `duplicate screen name "${name}"`);
      }
      current = name.toLowerCase();
      continue;
    }

    if (current === null) {
      throw new ConfigParseError(lineNumber, 'argument before first screen');
    }

    // `<name>[ \t]*=[ \t]*<value>`, Config.cpp:831-848.
    let i = firstOf(line, ' \t=', 0);
    if (i === 0) throw new ConfigParseError(lineNumber, 'missing argument name');
    if (i === -1) throw new ConfigParseError(lineNumber, 'missing =');
    const name = line.slice(0, i);
    i = firstNotOf(line, ' \t', i);
    if (i === -1 || line[i] !== '=') throw new ConfigParseError(lineNumber, 'missing =');
    i = firstNotOf(line, ' \t', i + 1);
    const value = i === -1 ? '' : line.slice(i);

    if (SCREEN_BOOL_KEYS.has(name as keyof ScreenOptions)) {
      b.setScreenOption(current, name as keyof ScreenOptions, parseBooleanStrict(value, lineNumber) as never);
    } else if (SCREEN_MODIFIER_KEYS.has(name as keyof ScreenOptions)) {
      b.setScreenOption(current, name as keyof ScreenOptions, parseModifierRemap(value, lineNumber) as never);
    } else if (name === 'switchCorners') {
      b.setScreenOption(current, 'switchCorners', parseCorners(value, lineNumber));
    } else if (name === 'switchCornerSize') {
      b.setScreenOption(current, 'switchCornerSize', parseIntStrict(value, lineNumber));
    } else {
      throw new ConfigParseError(lineNumber, `unknown argument "${name}"`);
    }
  }
}

/* -------------------------------------------------------------------------- */
/* section: links — Config::readSectionLinks, Config.cpp:912-983              */
/* -------------------------------------------------------------------------- */

const SIDE_NAMES: ReadonlySet<LinkSide> = new Set(['left', 'right', 'up', 'down']);

function readSectionLinks(ctx: ReadContext, b: Builder): void {
  let current: string | null = null; // lowercase canonical screen
  for (;;) {
    const ln = ctx.readLine();
    if (!ln) throw new ConfigParseError(ctx.currentLine(), 'unexpected end of links section');
    const { text: line, lineNumber } = ln;
    if (line === 'end') return;

    if (line[line.length - 1] === ':') {
      const name = line.slice(0, -1);
      if (!b.isScreen(name)) throw new ConfigParseError(lineNumber, `unknown screen name "${name}"`);
      if (!b.isCanonicalName(name)) throw new ConfigParseError(lineNumber, 'cannot use screen name alias here');
      current = name.toLowerCase();
      continue;
    }

    if (current === null) {
      throw new ConfigParseError(lineNumber, 'argument before first screen');
    }

    let i = 0;
    const sideParsed = parseNameWithArgs('link', line, '=', i, lineNumber);
    i = sideParsed.index + 1; // ++i past the '='
    const dstParsed = parseNameWithArgs('screen', line, '', i, lineNumber);

    if (!SIDE_NAMES.has(sideParsed.name as LinkSide)) {
      throw new ConfigParseError(lineNumber, `unknown side "${sideParsed.name}" in link`);
    }
    const side = sideParsed.name as LinkSide;

    const dstScreen = dstParsed.name;
    if (!b.isScreen(dstScreen)) {
      throw new ConfigParseError(lineNumber, `unknown screen name "${dstScreen}"`);
    }

    const fromRange = parseInterval(sideParsed.args, lineNumber);
    const toRange = parseInterval(dstParsed.args, lineNumber);

    b.connect(current, side, fromRange, dstScreen, toRange, lineNumber);
  }
}

/* -------------------------------------------------------------------------- */
/* section: aliases — Config::readSectionAliases, Config.cpp:985-1024         */
/* -------------------------------------------------------------------------- */

function readSectionAliases(ctx: ReadContext, b: Builder): void {
  let current: string | null = null;
  for (;;) {
    const ln = ctx.readLine();
    if (!ln) throw new ConfigParseError(ctx.currentLine(), 'unexpected end of aliases section');
    const { text: line, lineNumber } = ln;
    if (line === 'end') return;

    if (line[line.length - 1] === ':') {
      const name = line.slice(0, -1);
      if (!b.isScreen(name)) throw new ConfigParseError(lineNumber, `unknown screen name "${name}"`);
      if (!b.isCanonicalName(name)) throw new ConfigParseError(lineNumber, 'cannot use screen name alias here');
      current = name.toLowerCase();
      continue;
    }

    if (current === null) {
      throw new ConfigParseError(lineNumber, 'argument before first screen');
    }

    if (!isValidScreenName(line)) {
      throw new ConfigParseError(lineNumber, `invalid screen alias "${line}"`);
    }
    const canonical = b.screen(current).name;
    if (!b.addAlias(canonical, line)) {
      throw new ConfigParseError(lineNumber, `alias "${line}" is already used`);
    }
  }
}

/* -------------------------------------------------------------------------- */
/* section: options — Config::readSectionOptions, Config.cpp:680-799, plus    */
/* Config::parseCondition/parseAction, Config.cpp:1026-1252                   */
/* -------------------------------------------------------------------------- */

function parseCondition(b: Builder, name: string, args: readonly string[], lineNumber: number): Condition {
  if (name === 'keystroke') {
    if (args.length !== 1) throw new ConfigParseError(lineNumber, 'syntax for condition: keystroke(modifiers+key)');
    return { kind: 'keystroke', combo: parseKeystroke(args[0] as string, lineNumber) };
  }
  if (name === 'mousebutton') {
    if (args.length !== 1) throw new ConfigParseError(lineNumber, 'syntax for condition: mousebutton(modifiers+button)');
    const { modifiers, button } = parseMouseButton(args[0] as string, lineNumber);
    return { kind: 'mousebutton', modifiers, button };
  }
  if (name === 'connect') {
    if (args.length !== 1) throw new ConfigParseError(lineNumber, 'syntax for condition: connect([screen])');
    const raw = args[0] as string;
    if (raw === '') return { kind: 'connect', screen: '' };
    const canonical = b.getCanonicalName(raw);
    if (canonical === undefined) throw new ConfigParseError(lineNumber, `unknown screen name "${raw}" in connect`);
    return { kind: 'connect', screen: canonical };
  }
  throw new ConfigParseError(lineNumber, `unknown argument "${name}"`);
}

const BROADCAST_MODES = new Set(['off', 'on', 'toggle']);

/**
 * Config::parseAction, Config.cpp:1070-1252. Pushes directly into
 * `activateList`/`deactivateList` — see the `Action` union doc in model.ts
 * for why `keystroke`/`mousebutton` as actions always push their press
 * half onto `activateList` and their release half onto `deactivateList`
 * regardless of `wantsActivate` (Config.cpp:1091-1098, 1115-1122).
 */
function parseAction(
  b: Builder,
  name: string,
  args: readonly string[],
  lineNumber: number,
  activateList: Action[],
  deactivateList: Action[],
  wantsActivate: boolean,
): void {
  if (name === 'keystroke' || name === 'keyDown' || name === 'keyUp') {
    if (args.length < 1 || args.length > 2) {
      throw new ConfigParseError(lineNumber, 'syntax for action: keystroke(modifiers+key[,screens])');
    }
    const combo = parseKeystroke(args[0] as string, lineNumber);
    const screens = args.length === 2 ? b.parseScreensArg(args[1] as string, lineNumber) : [];

    if (name === 'keystroke') {
      activateList.push({ kind: 'keyDown', combo, screens });
      deactivateList.push({ kind: 'keyUp', combo, screens });
    } else {
      const action: Action = { kind: name, combo, screens };
      (wantsActivate ? activateList : deactivateList).push(action);
    }
    return;
  }

  if (name === 'mousebutton' || name === 'mouseDown' || name === 'mouseUp') {
    if (args.length !== 1) {
      throw new ConfigParseError(lineNumber, 'syntax for action: mousebutton(modifiers+button)');
    }
    const { modifiers, button } = parseMouseButton(args[0] as string, lineNumber);

    if (name === 'mousebutton') {
      activateList.push({ kind: 'mouseDown', modifiers, button });
      deactivateList.push({ kind: 'mouseUp', modifiers, button });
    } else {
      const action: Action = { kind: name, modifiers, button };
      (wantsActivate ? activateList : deactivateList).push(action);
    }
    return;
  }

  let action: Action;
  if (name === 'switchToScreen') {
    if (args.length !== 1) throw new ConfigParseError(lineNumber, 'syntax for action: switchToScreen(name)');
    const raw = args[0] as string;
    let screen = raw;
    if (b.isScreen(raw)) screen = b.getCanonicalName(raw) as string;
    else if (raw !== '') throw new ConfigParseError(lineNumber, 'unknown screen name in switchToScreen');
    action = { kind: 'switchToScreen', screen };
  } else if (name === 'toggleScreen') {
    // Config.cpp:1159-1161 never inspects `args` at all, so stray args are silently tolerated here too.
    action = { kind: 'toggleScreen' };
  } else if (name === 'switchInDirection') {
    if (args.length !== 1) throw new ConfigParseError(lineNumber, 'syntax for action: switchInDirection(<left|right|up|down>)');
    const dir = args[0] as string;
    if (dir !== 'left' && dir !== 'right' && dir !== 'up' && dir !== 'down') {
      throw new ConfigParseError(lineNumber, `unknown direction "${dir}" in switchToScreen`);
    }
    action = { kind: 'switchInDirection', direction: dir };
  } else if (name === 'lockCursorToScreen') {
    if (args.length > 1) throw new ConfigParseError(lineNumber, 'syntax for action: lockCursorToScreen([{off|on|toggle}])');
    let mode: 'off' | 'on' | 'toggle' = 'toggle';
    if (args.length === 1) {
      const a = args[0] as string;
      if (a !== 'off' && a !== 'on' && a !== 'toggle') {
        throw new ConfigParseError(lineNumber, 'syntax for action: lockCursorToScreen([{off|on|toggle}])');
      }
      mode = a;
    }
    action = { kind: 'lockCursorToScreen', mode };
  } else if (name === 'keyboardBroadcast') {
    if (args.length > 2) throw new ConfigParseError(lineNumber, 'syntax for action: keyboardBroadcast([{off|on|toggle}[,screens]])');
    let mode: 'off' | 'on' | 'toggle' = 'toggle';
    if (args.length >= 1) {
      const a = args[0] as string;
      if (!BROADCAST_MODES.has(a)) {
        throw new ConfigParseError(lineNumber, 'syntax for action: keyboardBroadcast([{off|on|toggle}[,screens]])');
      }
      mode = a as 'off' | 'on' | 'toggle';
    }
    const screens = args.length >= 2 ? b.parseScreensArg(args[1] as string, lineNumber) : [];
    action = { kind: 'keyboardBroadcast', mode, screens };
  } else {
    // `modifier(...)` is real C++ source but permanently `#if 0`-style
    // dead code (Config.cpp:1131-1141, "/* XXX -- not supported */") —
    // it is unreachable in the compiled parser, so `modifier(...)` falls
    // through to the same "unknown action" error real barrier gives it.
    throw new ConfigParseError(lineNumber, `unknown action argument "${name}"`);
  }

  (wantsActivate ? activateList : deactivateList).push(action);
}

/** Config.cpp:711-724: maps the config key to the GlobalOptions field it fills — `heartbeat`/`switchDelay`/`switchDoubleTap` all share the int parser but different keys. */
const GLOBAL_INT_KEY_NAMES: Readonly<Record<string, keyof GlobalOptions>> = {
  heartbeat: 'heartbeat',
  switchCornerSize: 'switchCornerSize',
  switchDelay: 'switchDelay',
  switchDoubleTap: 'switchDoubleTap',
};
const GLOBAL_BOOL_KEY_NAMES: Readonly<Record<string, keyof GlobalOptions>> = {
  switchNeedsShift: 'switchNeedsShift',
  switchNeedsControl: 'switchNeedsControl',
  switchNeedsAlt: 'switchNeedsAlt',
  screenSaverSync: 'screenSaverSync',
  relativeMouseMoves: 'relativeMouseMoves',
  win32KeepForeground: 'win32KeepForeground',
  clipboardSharing: 'clipboardSharing',
};

function readSectionOptions(ctx: ReadContext, b: Builder): void {
  for (;;) {
    const ln = ctx.readLine();
    if (!ln) throw new ConfigParseError(ctx.currentLine(), 'unexpected end of options section');
    const { text: line, lineNumber } = ln;
    if (line === 'end') return;

    let i = 0;
    const nameParsed = parseNameWithArgs('name', line, '=', i, lineNumber);
    i = nameParsed.index + 1; // ++i past '='
    const valParsed = parseNameWithArgs('value', line, ',;\n', i, lineNumber);
    i = valParsed.index;
    const { name, args: nameArgs } = nameParsed;
    const { name: value, args: valueArgs } = valParsed;

    let handled = true;
    if (name === 'address') {
      // C++ resolves DNS here (NetworkAddress(value,kDefaultPort).resolve(),
      // Config.cpp:704-709) and would throw on a malformed host/port; a
      // browser sandbox cannot perform that resolution, so this parser
      // stores the opaque string and defers validation to the transport.
      // Unlike every other option, later `address = ...` lines simply
      // overwrite earlier ones (direct field assignment, not the
      // addOption()-based "first wins" map insert every other key below
      // uses) — see the Builder.addOption doc and quirk notes in the test file.
      b.address = value;
    } else if (name in GLOBAL_INT_KEY_NAMES) {
      b.setGlobalOption(GLOBAL_INT_KEY_NAMES[name] as keyof GlobalOptions, parseIntStrict(value, lineNumber) as never);
    } else if (name === 'switchCorners') {
      b.setGlobalOption('switchCorners', parseCorners(value, lineNumber));
    } else if (name in GLOBAL_BOOL_KEY_NAMES) {
      b.setGlobalOption(GLOBAL_BOOL_KEY_NAMES[name] as keyof GlobalOptions, parseBooleanStrict(value, lineNumber) as never);
    } else {
      handled = false;
    }

    if (handled) {
      if (i < line.length && (line[i] === ',' || line[i] === ';')) {
        throw new ConfigParseError(lineNumber, `to many arguments to ${name}`);
      }
      continue;
    }

    // Not a known global-option keyword: the whole line is a hotkey rule.
    const condition = parseCondition(b, name, nameArgs, lineNumber);
    const activate: Action[] = [];
    const deactivate: Action[] = [];

    if (value !== '' || line[i] !== ';') {
      parseAction(b, value, valueArgs, lineNumber, activate, deactivate, true);
    }

    while (i < line.length && line[i] !== ';') {
      i++;
      const vp = parseNameWithArgs('value', line, ',;\n', i, lineNumber);
      i = vp.index;
      parseAction(b, vp.name, vp.args, lineNumber, activate, deactivate, true);
    }

    if (i < line.length && line[i] === ';') {
      // "allow trailing ';'": Config.cpp:775-784.
      let k = firstNotOf(line, ' \t', i + 1);
      k = k === -1 ? line.length : k - 1;
      i = k;
      while (i < line.length) {
        i++;
        const vp = parseNameWithArgs('value', line, ',\n', i, lineNumber);
        i = vp.index;
        parseAction(b, vp.name, vp.args, lineNumber, activate, deactivate, false);
      }
    }

    b.rules.push({ condition, activate, deactivate });
  }
}

/* -------------------------------------------------------------------------- */
/* Top level: Config::read / Config::readSection, Config.cpp:596-604, 631-678 */
/* -------------------------------------------------------------------------- */

const SECTION_HEADER_PREFIX = 'section:';

function readSection(ctx: ReadContext, b: Builder): boolean {
  const first = ctx.readLine();
  if (!first) return false; // no more sections — EOF is not an error here.
  const { text: line, lineNumber } = first;

  if (!line.startsWith(SECTION_HEADER_PREFIX)) {
    throw new ConfigParseError(lineNumber, 'found data outside section');
  }

  const rest = line.slice(SECTION_HEADER_PREFIX.length);
  const start = firstNotOf(rest, ' \t', 0);
  if (start === -1) {
    throw new ConfigParseError(lineNumber, 'section name is missing');
  }
  const name = rest.slice(start);
  if (firstOf(name, ' \t', 0) !== -1) {
    throw new ConfigParseError(lineNumber, 'unexpected data after section name');
  }

  switch (name) {
    case 'options':
      readSectionOptions(ctx, b);
      break;
    case 'screens':
      readSectionScreens(ctx, b);
      break;
    case 'links':
      readSectionLinks(ctx, b);
      break;
    case 'aliases':
      readSectionAliases(ctx, b);
      break;
    default:
      throw new ConfigParseError(lineNumber, `unknown section name "${name}"`);
  }
  return true;
}

/**
 * Parses barrier.conf text into a ConfigModel, or throws ConfigParseError
 * with a 1-based line number and an actionable message. Sections may
 * appear in any order and any number of times (Config.cpp:596-604 loops
 * readSection unconditionally); a duplicate `section: options`/etc. merges
 * into the same accumulating state exactly as the C++ reader does, subject
 * to the "first option occurrence wins" quirk noted in Builder.setGlobalOption/
 * setScreenOption.
 */
export function parse(text: string): ConfigModel {
  const ctx = new ReadContext(text);
  const b = new Builder();
  while (readSection(ctx, b)) {
    // keep consuming sections until EOF
  }
  return b.toModel();
}
