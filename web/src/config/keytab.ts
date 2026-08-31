/*
 * Open-Source-KVM -- browser console
 *
 * Key-name and modifier-name vocabulary for the barrier.conf keystroke
 * grammar. Ported verbatim from the C++ name tables so that parse.ts and
 * serialize.ts can share one source of truth for "which key tokens exist".
 *
 * Source of truth: src/lib/barrier/key_types.cpp:22-217 (kKeyNameMap,
 * kModifierNameMap). Both tables are matched CASE-SENSITIVELY by the C++
 * side (std::map<std::string,...> with the default comparator, no
 * CaselessCmp) — see KeyMap::parseKey/parseModifiers, KeyMap.cpp:1188-1270.
 *
 * We only need the *names*, not the numeric KeyIDs kKeyNameMap maps them
 * to: this config parser stores whichever token literally appeared in the
 * file (or is chosen by the caller building a model) and passes it through
 * unchanged, exactly as Config.cpp itself does — the key/modifier grammar
 * lives entirely in barrier::KeyMap, which Config.cpp/InputFilter.cpp only
 * ever call through opaque strings, never touching KeyID values directly
 * at the Config layer. Encoding the numeric KeyID table as well would add
 * a second, easy-to-drift copy of key_types.h for no behavioural benefit
 * here — the wire codec in protocol/ is the module that actually needs
 * numeric KeyIDs, and it has its own source of truth for that.
 */

/**
 * Every key-name token kKeyNameMap accepts (key_types.cpp:22-201), in
 * table order. A single printable ASCII character (33..126) and the
 * `\uXXXX` escape are accepted by the C++ parser as *fallback* forms when
 * a token isn't in this table (KeyMap::parseKey, KeyMap.cpp:1188-1213) —
 * see isSingleGraphicChar()/isUnicodeEscape() in parse.ts for those.
 */
export const KEY_NAMES: ReadonlySet<string> = new Set([
  'AltGr', 'Alt_L', 'Alt_R',
  'AppMail', 'AppMedia', 'AppUser1', 'AppUser2',
  'AudioDown', 'AudioMute', 'AudioNext', 'AudioPlay', 'AudioPrev', 'AudioStop', 'AudioUp',
  'BackSpace', 'Begin', 'Break',
  'Cancel', 'CapsLock', 'Clear', 'Control_L', 'Control_R',
  'Delete', 'Down',
  'EisuToggle', 'Eject', 'End', 'Escape', 'Execute',
  'F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9', 'F10',
  'F11', 'F12', 'F13', 'F14', 'F15', 'F16', 'F17', 'F18', 'F19', 'F20',
  'F21', 'F22', 'F23', 'F24', 'F25', 'F26', 'F27', 'F28', 'F29', 'F30',
  'F31', 'F32', 'F33', 'F34', 'F35',
  'Find', 'Help', 'Henkan', 'Home', 'Hyper_L', 'Hyper_R',
  'Insert',
  'Kana',
  'KP_0', 'KP_1', 'KP_2', 'KP_3', 'KP_4', 'KP_5', 'KP_6', 'KP_7', 'KP_8', 'KP_9',
  'KP_Add', 'KP_Begin', 'KP_Decimal', 'KP_Delete', 'KP_Divide', 'KP_Down', 'KP_End',
  'KP_Enter', 'KP_Equal', 'KP_F1', 'KP_F2', 'KP_F3', 'KP_F4', 'KP_Home', 'KP_Insert',
  'KP_Left', 'KP_Multiply', 'KP_PageDown', 'KP_PageUp', 'KP_Right', 'KP_Separator',
  'KP_Space', 'KP_Subtract', 'KP_Tab', 'KP_Up',
  'Left', 'LeftTab', 'Linefeed',
  'Menu', 'Meta_L', 'Meta_R', 'Muhenkan',
  'NumLock',
  'PageDown', 'PageUp', 'Pause', 'Print',
  'Redo', 'Return', 'Right',
  'ScrollLock', 'Select', 'ShiftLock', 'Shift_L', 'Shift_R', 'Sleep',
  'Super_L', 'Super_R', 'SysReq',
  'Tab',
  'Undo', 'Up',
  'WWWBack', 'WWWFavorites', 'WWWForward', 'WWWHome', 'WWWRefresh', 'WWWSearch', 'WWWStop',
  'Zenkaku',
  'Space', 'Exclaim', 'DoubleQuote', 'Number', 'Dollar', 'Percent', 'Ampersand', 'Apostrophe',
  'ParenthesisL', 'ParenthesisR', 'Asterisk', 'Plus', 'Comma', 'Minus', 'Period', 'Slash',
  'Colon', 'Semicolon', 'Less', 'Equal', 'Greater', 'Question', 'At',
  'BracketL', 'Backslash', 'BracketR', 'Circumflex', 'Underscore', 'Grave',
  'BraceL', 'Bar', 'BraceR', 'Tilde',
  'Copy', 'Cut', 'Open', 'Paste', 'Props', 'Front',
]);

/**
 * Modifier tokens usable in a keystroke/mousebutton combo
 * (key_types.cpp:203-213). CapsLock/NumLock/ScrollLock are commented out
 * in the source table and must stay absent here.
 */
export const MODIFIER_NAMES: ReadonlySet<string> = new Set(['Alt', 'AltGr', 'Control', 'Meta', 'Shift', 'Super']);
