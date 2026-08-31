/*
 * Open-Source-KVM -- browser console
 *
 * Typed JSON data model for barrier.conf, the config file read/written by
 * `Config` in src/lib/server/Config.cpp. This module has no parsing logic —
 * see parse.ts/serialize.ts — it only defines the shape a config is
 * represented as once it has been read, and that parse(serialize(model))
 * must round-trip through unchanged.
 *
 * Every field here is traceable to a construct in Config.cpp; see that file
 * (cited by line below) for the authoritative grammar. Where this model
 * differs from a literal transliteration of Config's in-memory structures,
 * the comment says why.
 */

/** The four corners a switch/lock action can be anchored to (Config.cpp:172-188, option_types.h). */
export type Corner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

/** Fixed emission order used by Config::getOptionValue (Config.cpp:1417-1431) — top-left, top-right, bottom-left, bottom-right. */
export const CORNER_ORDER: readonly Corner[] = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];

/**
 * Values accepted by parseModifierKey (Config.cpp:1938-1962) for the
 * per-screen shift/ctrl/alt/altgr/meta/super modifier-remap options.
 * "none" means "do not remap" (kKeyModifierIDNull).
 */
export type ModifierRemap = 'shift' | 'ctrl' | 'alt' | 'altgr' | 'meta' | 'super' | 'none';

/**
 * Per-screen options table (Config.cpp:851-906). Every key here maps 1:1 to
 * an OptionID the C++ parser recognizes for `section: screens` bodies; an
 * unrecognized key is a hard parse error there (Config.cpp:904-906), so the
 * serializer must never invent a key outside this set. A field is present
 * in this object only when the source file actually set it — omission means
 * "not configured", never "false"/"0"/"none".
 */
export interface ScreenOptions {
  halfDuplexCapsLock?: boolean;
  halfDuplexNumLock?: boolean;
  halfDuplexScrollLock?: boolean;
  shift?: ModifierRemap;
  ctrl?: ModifierRemap;
  alt?: ModifierRemap;
  altgr?: ModifierRemap;
  meta?: ModifierRemap;
  super?: ModifierRemap;
  xtestIsXineramaUnaware?: boolean;
  /** [] means "none" (kNoCornerMask) written explicitly; omission means the key was absent. */
  switchCorners?: readonly Corner[];
  switchCornerSize?: number;
  preserveFocus?: boolean;
}

/**
 * Global options table (Config::readSectionOptions, Config.cpp:701-757).
 * `switchCorners`/`switchCornerSize` also exist per-screen (ScreenOptions)
 * and the two are NOT merged by Config — a config may legally set both a
 * global and a per-screen value and this model keeps them independent,
 * mirroring m_globalOptions vs. Cell::m_options (Config.cpp:280-296).
 * There is no clipboardSharingSize/disableLockToScreen option in this
 * codebase (grep of src/lib and src/gui both come up empty) — do not add
 * one here even if a UI mockup elsewhere assumes it exists.
 */
export interface GlobalOptions {
  heartbeat?: number;
  switchCorners?: readonly Corner[];
  switchCornerSize?: number;
  switchDelay?: number;
  switchDoubleTap?: number;
  switchNeedsShift?: boolean;
  switchNeedsControl?: boolean;
  switchNeedsAlt?: boolean;
  screenSaverSync?: boolean;
  relativeMouseMoves?: boolean;
  win32KeepForeground?: boolean;
  clipboardSharing?: boolean;
}

/**
 * A screen entry (Config::readSectionScreens, Config.cpp:802-910, plus
 * aliases from readSectionAliases, Config.cpp:986-1024). `name` is the
 * canonical name; `aliases` are additional case-insensitive names that
 * resolve to it. isValidScreenName (Config.cpp:343-398) governs both —
 * see isValidScreenName() in parse.ts, which replicates it exactly
 * including the "name ending in a trailing dot is legal" leniency
 * (Config.cpp:349-350, 360-363).
 */
export interface ScreenModel {
  name: string;
  aliases: readonly string[];
  options: ScreenOptions;
}

/** kLeft/kRight/kTop/kBottom, spelled the way the file format spells them (Config.cpp:955-966). */
export type LinkSide = 'left' | 'right' | 'up' | 'down';

/**
 * One `<side>[(<s0>,<e0>)] = <dstScreen>[(<s1>,<e1>)]` line from
 * `section: links` (Config::readSectionLinks, Config.cpp:912-983). Links
 * are directional and are NOT auto-symmetrized by Config — a config that
 * wants motion to work both ways must state both directions explicitly
 * (barrier.conf.example does this for moe/larry/curly). One entry here is
 * exactly one such line; the model never invents a reverse edge.
 *
 * Ranges are integer percentages 0..100 with start < end, matching the
 * file's units (ConfigReadContext::parseInterval, Config.cpp:2047-2074,
 * stores them internally as 0.0..1.0 floats, but the wire/text form and
 * this model both use 0..100 integers). [0, 100] is exactly the default
 * "whole edge" interval and is the form written when no `(a,b)` suffix was
 * present in the source (Config::formatInterval, Config.cpp:622-629).
 */
export interface LinkModel {
  from: string;
  side: LinkSide;
  fromRange: readonly [number, number];
  to: string;
  toRange: readonly [number, number];
}

/**
 * Modifier tokens accepted in a keystroke/mousebutton combo
 * (kModifierNameMap, key_types.cpp:203-213). Matched case-sensitively by
 * the C++ side (KeyMap::parseModifiers, KeyMap.cpp:1223-1268) — unlike
 * corners/booleans/modifier-remap *values*, this table is NOT case-folded.
 * CapsLock/NumLock/ScrollLock exist as KeyModifierMask bits elsewhere but
 * their name-table entries are commented out (key_types.cpp:210-213), so
 * they can never appear as a modifier token in this grammar.
 */
export type ModifierToken = 'Shift' | 'Control' | 'Alt' | 'Meta' | 'Super' | 'AltGr';

/** Emission order used by KeyMap::formatKey (KeyMap.cpp:1160-1166): ascending KeyModifierMask bit value. */
export const MODIFIER_TOKEN_ORDER: readonly ModifierToken[] = ['Shift', 'Control', 'Alt', 'Meta', 'Super', 'AltGr'];

/**
 * A parsed `modifiers+key` combo. `key` is the exact token that should be
 * emitted back into a config: a table name from kKeyNameMap (case-sensitive,
 * key_types.cpp:22-201), a single printable ASCII character, a `\\uXXXX`
 * escape, or the empty string for a modifiers-only keystroke (legal per
 * ConfigReadContext::parseKeystroke, Config.cpp:2185-2205 — a keystroke may
 * have a key of kKeyNone as long as the modifier mask is non-zero).
 */
export interface KeyCombo {
  modifiers: readonly ModifierToken[];
  key: string;
}

/**
 * Conditions accepted by Config::parseCondition (Config.cpp:1028-1068).
 * `connect`'s `screen` is `""` for "any screen" (the parser accepts an
 * empty arg there and only validates non-empty args against known screens,
 * Config.cpp:1056-1063).
 */
export type Condition =
  | { readonly kind: 'keystroke'; readonly combo: KeyCombo }
  | { readonly kind: 'mousebutton'; readonly modifiers: readonly ModifierToken[]; readonly button: number }
  | { readonly kind: 'connect'; readonly screen: string };

/**
 * Actions accepted by Config::parseAction (Config.cpp:1070-1252).
 *
 * `keystroke(...)`/`mousebutton(...)` are deliberately NOT modeled as their
 * own action kinds. When used as an action (not a condition) the C++ parser
 * expands each into a press/release pair with a genuinely odd rule: the
 * press half always lands in the rule's *activate* list and the release
 * half always lands in the *deactivate* list, regardless of which side of
 * the `;` the `keystroke(...)`/`mousebutton(...)` token itself appeared on
 * (Config.cpp:1091-1098 keystroke, 1115-1122 mousebutton — note `activate`
 * is unconditionally overwritten to `false` right before the trailing
 * `rule.adoptAction(action, activate)`, so a call made *from the deactivate
 * loop* still pushes its press action onto the activate list). The
 * canonical writer (`operator<<`, via InputFilter::Rule::format,
 * InputFilter.cpp:836-868) can never reproduce the shorthand either way —
 * it only ever emits `keyDown(...)`/`keyUp(...)` — so this model stores the
 * already-expanded primitives and the parser performs the same expansion
 * (see parse.ts's parseAction), never keeping a distinguishable
 * "keystroke-as-action" marker.
 *
 * `screens`: `[]` means no screens argument was written at all (bare
 * `keyDown(mods+key)`); `['*']` means the literal wildcard
 * `keyDown(mods+key,*)`; anything else is emitted colon-joined. Per
 * IKeyState::KeyInfo::join (IKeyState.cpp:120-141), the C++ side collects
 * screens into a `std::set<std::string>` (ordinary, case-sensitive,
 * *not* CaselessCmp) and joins it *at parse time* — the moment
 * `ConfigReadContext::parseKeystroke`/`parseScreens` builds the `KeyInfo`,
 * not later when the config is written back out (IKeyState.cpp:52-67 calls
 * `join()` directly from `KeyInfo::alloc`). So `parse.ts` itself dedupes,
 * sorts, and collapses a `*`-containing list down to `['*']`
 * (`Builder.parseScreensArg`) — a value coming out of `parse()` is never
 * observed unsorted, matching the fact that no real `Config` object can
 * hold one either. `serialize.ts` applies the same normalization again
 * only because this field's *type* doesn't forbid a hand-built model from
 * supplying an unsorted/duplicate/mixed-wildcard array directly.
 */
export type Action =
  | { readonly kind: 'keyDown' | 'keyUp'; readonly combo: KeyCombo; readonly screens: readonly string[] }
  | { readonly kind: 'mouseDown' | 'mouseUp'; readonly modifiers: readonly ModifierToken[]; readonly button: number }
  | { readonly kind: 'switchToScreen'; readonly screen: string }
  | { readonly kind: 'toggleScreen' }
  | { readonly kind: 'switchInDirection'; readonly direction: LinkSide }
  | { readonly kind: 'lockCursorToScreen'; readonly mode: 'off' | 'on' | 'toggle' }
  | { readonly kind: 'keyboardBroadcast'; readonly mode: 'off' | 'on' | 'toggle'; readonly screens: readonly string[] };

/**
 * One hotkey/action rule from a non-keyword line in `section: options`
 * (Config.cpp:758-796). `deactivate: []` and an absent `;` clause are the
 * same thing on the wire; the serializer must only emit `; ...` when this
 * array is non-empty (InputFilter::Rule::format, InputFilter.cpp:854-865).
 * Rule ORDER is preserved and is significant to the C++ runtime's matching
 * (first rule whose condition matches wins, InputFilter::handleEvent,
 * InputFilter.cpp:1082-1101), so `rules` is an ordered array, not a set.
 */
export interface Rule {
  readonly condition: Condition;
  readonly activate: readonly Action[];
  readonly deactivate: readonly Action[];
}

/**
 * The whole config file. `address` is deliberately an opaque `host[:port]`
 * string, never resolved: the reference parser resolves DNS at config-parse
 * time (`NetworkAddress(...).resolve()`, Config.cpp:704-709), which a
 * browser sandbox cannot and should not attempt — resolution belongs to
 * whatever transport layer eventually opens the connection, not this
 * parser. `null` means no `address = ...` line was present.
 */
export interface ConfigModel {
  readonly address: string | null;
  readonly screens: readonly ScreenModel[];
  readonly links: readonly LinkModel[];
  readonly options: GlobalOptions;
  readonly rules: readonly Rule[];
}

/** Thrown by parse() with a line number a person can act on (Config.cpp's XConfigRead equivalent, Config.cpp:2263-2286). */
export class ConfigParseError extends Error {
  constructor(
    public readonly line: number,
    message: string,
  ) {
    super(`line ${line}: ${message}`);
    this.name = 'ConfigParseError';
  }
}
