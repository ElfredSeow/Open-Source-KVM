/*
 * Open-Source-KVM -- browser console
 *
 * ConfigModel -> barrier.conf text.
 *
 * This targets the CANONICAL grammar `Config`'s own `operator<<` writes
 * (Config.cpp:1747-1839, InputFilter::Rule::format at InputFilter.cpp:836-868,
 * KeyMap::formatKey at KeyMap.cpp:1155-1178), not the separate, lossier
 * dialect the Qt GUI's `operator<<(QTextStream&, const ServerConfig&)`
 * writes (src/gui/src/ServerConfig.cpp:211-282) — see config.md §9 for why
 * that GUI path is not a suitable model to imitate.
 *
 * Two deliberate departures from a literal port of the C++ writer are
 * documented inline below, both because a literal port would make
 * `parse(serialize(model)) === model` false for legal models:
 *   1. keyboardBroadcast(mode,*) — see formatScreensArg.
 *   2. A rule with empty activate AND empty deactivate lists — see formatRule.
 */

import {
  CORNER_ORDER,
  MODIFIER_TOKEN_ORDER,
  type Action,
  type Condition,
  type ConfigModel,
  type Corner,
  type GlobalOptions,
  type KeyCombo,
  type ModifierToken,
  type Rule,
  type ScreenOptions,
} from './model.js';

/** KeyMap::formatKey, KeyMap.cpp:1155-1178: modifiers in ascending KeyModifierMask bit order, each followed by '+', trailing '+' dropped if there's no key text. */
function formatKeyCombo(combo: KeyCombo): string {
  let x = '';
  for (const mod of MODIFIER_TOKEN_ORDER) {
    if (combo.modifiers.includes(mod)) x += `${mod}+`;
  }
  if (combo.key !== '') {
    x += combo.key;
  } else if (x !== '') {
    x = x.slice(0, -1);
  }
  return x;
}

/** Same modifier-formatting rule as formatKeyCombo, used standalone for mousebutton/mouseDown/mouseUp which have no key component (KeyMap::formatKey(kKeyNone, mask) at InputFilter.cpp:187, 628). */
function formatModifiers(modifiers: readonly ModifierToken[]): string {
  return formatKeyCombo({ modifiers, key: '' });
}

/**
 * IKeyState::KeyInfo::join, IKeyState.cpp:120-141: screens are collected
 * into an ordinary (case-sensitive, non-caseless) std::set before joining,
 * so the file the C++ core itself writes always has multi-screen lists
 * deduplicated and sorted ascending by plain string comparison — even if
 * the in-memory rule remembers a different original order. We replicate
 * that sort/dedup here so our output matches what the reference writer
 * would produce for the same semantic rule.
 */
function formatScreensList(screens: readonly string[]): string {
  return [...new Set(screens)].sort().join(':');
}

/**
 * keyDown/keyUp: KeystrokeAction::format, InputFilter.cpp:543-564.
 *
 * keyboardBroadcast in the reference writer (KeyboardBroadcastAction::format,
 * InputFilter.cpp:471-484) treats `screens == ['*']` the SAME as
 * `screens == []` — both collapse to a bare `keyboardBroadcast(mode)` with
 * no screens argument at all, because the check is
 * `m_screens.empty() || m_screens[0] == '*'`. That is a real information
 * loss in the reference implementation: re-reading that line yields
 * `screens: []`, never `['*']`, so the reference writer cannot round-trip
 * an explicit wildcard through itself. Since this module's own parser DOES
 * distinguish `[]` from `['*']` (as does keyDown/keyUp's format, which
 * writes `,*` for a wildcard), we use the keyDown/keyUp convention
 * everywhere — including keyboardBroadcast — so `parse(serialize(m)) === m`
 * holds for every model this parser can produce. The result is still a
 * line the real `barriers`/`barrierc` parser accepts (ConfigReadContext::
 * parseScreens treats `*` identically regardless of which action reads
 * it, Config.cpp:1254-1289) — it just isn't literally the same bytes the
 * reference *writer* would have produced for a wildcard broadcast rule.
 */
function formatScreensArg(screens: readonly string[]): string {
  if (screens.length === 0) return '';
  if (screens.includes('*')) return ',*';
  return `,${formatScreensList(screens)}`;
}

function formatCondition(condition: Condition): string {
  switch (condition.kind) {
    case 'keystroke':
      return `keystroke(${formatKeyCombo(condition.combo)})`;
    case 'mousebutton': {
      const mods = formatModifiers(condition.modifiers);
      return `mousebutton(${mods}${mods ? '+' : ''}${condition.button})`;
    }
    case 'connect':
      return `connect(${condition.screen})`;
  }
}

function formatAction(action: Action): string {
  switch (action.kind) {
    case 'keyDown':
    case 'keyUp':
      return `${action.kind}(${formatKeyCombo(action.combo)}${formatScreensArg(action.screens)})`;
    case 'mouseDown':
    case 'mouseUp': {
      const mods = formatModifiers(action.modifiers);
      return `${action.kind}(${mods}${mods ? '+' : ''}${action.button})`;
    }
    case 'switchToScreen':
      return `switchToScreen(${action.screen})`;
    case 'toggleScreen':
      // NEVER emit "()" here — Action.cpp:49-52 documents that the config
      // grammar can't distinguish a bare word from word() with zero args,
      // and ToggleScreenAction::format (InputFilter.cpp:378-382) only ever
      // emits the bare word.
      return 'toggleScreen';
    case 'switchInDirection':
      return `switchInDirection(${action.direction})`;
    case 'lockCursorToScreen':
      return `lockCursorToScreen(${action.mode})`;
    case 'keyboardBroadcast':
      return `keyboardBroadcast(${action.mode}${formatScreensArg(action.screens)})`;
  }
}

/**
 * InputFilter::Rule::format, InputFilter.cpp:836-868 — with one addition.
 * A rule with BOTH activate and deactivate empty (legal: parsed from a
 * source line like `cond = ;`, see readSectionOptions's "allow trailing
 * ';'" handling, Config.cpp:775-784) formats, in the reference
 * implementation, as `cond = ` with nothing after the `=` at all. That
 * text is NOT re-parseable — ConfigReadContext::parseNameWithArgs
 * unconditionally demands a "value" token right after `=`
 * (Config.cpp:699, 2081-2084) and throws "missing value" on a line that
 * ends there. This is a real gap in the reference writer (nothing in the
 * reviewed source ever constructs such a rule today, so it likely goes
 * unexercised) — this serializer closes it by always emitting a bare `;`
 * for that case, which parses back to the same empty/empty rule and is
 * valid input to the real `barriers`/`barrierc` parser.
 */
function formatRule(rule: Rule): string {
  const condText = formatCondition(rule.condition);
  const activateText = rule.activate.map(formatAction).join(', ');

  if (rule.deactivate.length > 0) {
    const deactivateText = rule.deactivate.map(formatAction).join(', ');
    return `${condText} = ${activateText}; ${deactivateText}`;
  }
  if (rule.activate.length === 0) {
    return `${condText} = ;`;
  }
  return `${condText} = ${activateText}`;
}

/** Config::getOptionValue's corner branch, Config.cpp:1417-1432: "none" plus one " +<name>" per set corner, in top-left/top-right/bottom-left/bottom-right order — no trailing space. */
function formatCorners(corners: readonly Corner[]): string {
  let result = 'none';
  for (const c of CORNER_ORDER) {
    if (corners.includes(c)) result += ` +${c}`;
  }
  return result;
}

function formatBoolean(value: boolean): string {
  return value ? 'true' : 'false';
}

/** Range suffix per Config::formatInterval, Config.cpp:622-629: omitted entirely for the default whole-edge [0,100] interval. */
function formatRange(range: readonly [number, number]): string {
  if (range[0] === 0 && range[1] === 100) return '';
  return `(${range[0]},${range[1]})`;
}

/**
 * Per-screen option lines in the exact key strings Config::getOptionName
 * returns (Config.cpp:1291-1364). Emission order here doesn't matter to
 * the parser (Config.cpp:906-907's exhaustive-key-switch never checks
 * order), so this list is simply declaration order from model.ts rather
 * than the numeric OptionID order the real `std::map<OptionID,...>` would
 * iterate in.
 */
function formatScreenOptionLines(options: ScreenOptions): string[] {
  const lines: string[] = [];
  if (options.halfDuplexCapsLock !== undefined) lines.push(`\t\thalfDuplexCapsLock = ${formatBoolean(options.halfDuplexCapsLock)}`);
  if (options.halfDuplexNumLock !== undefined) lines.push(`\t\thalfDuplexNumLock = ${formatBoolean(options.halfDuplexNumLock)}`);
  if (options.halfDuplexScrollLock !== undefined) lines.push(`\t\thalfDuplexScrollLock = ${formatBoolean(options.halfDuplexScrollLock)}`);
  if (options.shift !== undefined) lines.push(`\t\tshift = ${options.shift}`);
  if (options.ctrl !== undefined) lines.push(`\t\tctrl = ${options.ctrl}`);
  if (options.alt !== undefined) lines.push(`\t\talt = ${options.alt}`);
  if (options.altgr !== undefined) lines.push(`\t\taltgr = ${options.altgr}`);
  if (options.meta !== undefined) lines.push(`\t\tmeta = ${options.meta}`);
  if (options.super !== undefined) lines.push(`\t\tsuper = ${options.super}`);
  if (options.xtestIsXineramaUnaware !== undefined) lines.push(`\t\txtestIsXineramaUnaware = ${formatBoolean(options.xtestIsXineramaUnaware)}`);
  if (options.switchCorners !== undefined) lines.push(`\t\tswitchCorners = ${formatCorners(options.switchCorners)}`);
  if (options.switchCornerSize !== undefined) lines.push(`\t\tswitchCornerSize = ${options.switchCornerSize}`);
  if (options.preserveFocus !== undefined) lines.push(`\t\tpreserveFocus = ${formatBoolean(options.preserveFocus)}`);
  return lines;
}

function formatGlobalOptionLines(options: GlobalOptions): string[] {
  const lines: string[] = [];
  if (options.heartbeat !== undefined) lines.push(`\theartbeat = ${options.heartbeat}`);
  if (options.switchCorners !== undefined) lines.push(`\tswitchCorners = ${formatCorners(options.switchCorners)}`);
  if (options.switchCornerSize !== undefined) lines.push(`\tswitchCornerSize = ${options.switchCornerSize}`);
  if (options.switchDelay !== undefined) lines.push(`\tswitchDelay = ${options.switchDelay}`);
  if (options.switchDoubleTap !== undefined) lines.push(`\tswitchDoubleTap = ${options.switchDoubleTap}`);
  if (options.switchNeedsShift !== undefined) lines.push(`\tswitchNeedsShift = ${formatBoolean(options.switchNeedsShift)}`);
  if (options.switchNeedsControl !== undefined) lines.push(`\tswitchNeedsControl = ${formatBoolean(options.switchNeedsControl)}`);
  if (options.switchNeedsAlt !== undefined) lines.push(`\tswitchNeedsAlt = ${formatBoolean(options.switchNeedsAlt)}`);
  if (options.screenSaverSync !== undefined) lines.push(`\tscreenSaverSync = ${formatBoolean(options.screenSaverSync)}`);
  if (options.relativeMouseMoves !== undefined) lines.push(`\trelativeMouseMoves = ${formatBoolean(options.relativeMouseMoves)}`);
  if (options.win32KeepForeground !== undefined) lines.push(`\twin32KeepForeground = ${formatBoolean(options.win32KeepForeground)}`);
  if (options.clipboardSharing !== undefined) lines.push(`\tclipboardSharing = ${formatBoolean(options.clipboardSharing)}`);
  return lines;
}

/**
 * Serializes a ConfigModel to barrier.conf text the reference `Config`
 * parser accepts. Section order (screens, links, aliases, options) matches
 * `operator<<(std::ostream&, const Config&)` (Config.cpp:1747-1839) purely
 * for reviewability — Config::read accepts sections in any order
 * (Config.cpp:596-604), so this order is not required for correctness.
 */
export function serialize(model: ConfigModel): string {
  const lines: string[] = [];

  lines.push('section: screens');
  for (const screen of model.screens) {
    lines.push(`\t${screen.name}:`);
    lines.push(...formatScreenOptionLines(screen.options));
  }
  lines.push('end');

  lines.push('section: links');
  for (const screen of model.screens) {
    // Every screen gets a header line even with zero outgoing links here,
    // matching the reference writer's unconditional per-screen loop
    // (Config.cpp:1773-1786) — an empty block is legal (readSectionLinks
    // just never sees an argument line for it before the next header/`end`).
    lines.push(`\t${screen.name}:`);
    for (const link of model.links) {
      if (link.from.toLowerCase() !== screen.name.toLowerCase()) continue;
      lines.push(`\t\t${link.side}${formatRange(link.fromRange)} = ${link.to}${formatRange(link.toRange)}`);
    }
  }
  lines.push('end');

  const hasAliases = model.screens.some((s) => s.aliases.length > 0);
  if (hasAliases) {
    // Reference writer sorts screens/aliases alphabetically via a caseless
    // multimap (Config.cpp:1792-1814); we preserve the model's own screen
    // and alias order instead, which the parser does not care about
    // (order carries no grammar meaning in `section: aliases`).
    lines.push('section: aliases');
    for (const screen of model.screens) {
      if (screen.aliases.length === 0) continue;
      lines.push(`\t${screen.name}:`);
      for (const alias of screen.aliases) {
        lines.push(`\t\t${alias}`);
      }
    }
    lines.push('end');
  }

  lines.push('section: options');
  lines.push(...formatGlobalOptionLines(model.options));
  if (model.address !== null) {
    lines.push(`\taddress = ${model.address}`);
  }
  for (const rule of model.rules) {
    lines.push(`\t${formatRule(rule)}`);
  }
  lines.push('end');

  return `${lines.join('\n')}\n`;
}
