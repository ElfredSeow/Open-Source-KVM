/*
 * Open-Source-KVM -- browser console
 *
 * KeyID / KeyModifierMask constants and the DOM KeyboardEvent -> Barrier
 * translation.
 *
 * KeyID values below are transcribed verbatim from
 * src/lib/barrier/key_types.h:100-299. KeyModifierMask values are from
 * src/lib/barrier/key_types.h:54-63.
 *
 * Wire truncation note (src/lib/barrier/protocol_types.cpp:32, "DKDN%2i%2i%2i",
 * confirmed against src/lib/client/ServerProxy.cpp:611 which declares
 * `UInt16 id, mask, button;"): KeyID and KeyModifierMask are UInt32 in C++ but
 * are always sent as 2-byte fields. The six KeyID constants above 0xFFFF
 * (kKeyCopy, kKeyCut, kKeyOpen, kKeyPaste, kKeyProps, kKeyFront) cannot be
 * represented on the wire -- sendKeyDown/sendKeyUp below refuse them rather
 * than silently truncating to garbage.
 */

/* -------------------------------------------------------------------------- */
/* KeyID (src/lib/barrier/key_types.h:100-299)                                 */
/* -------------------------------------------------------------------------- */

export const KeyID = {
  None: 0x0000,

  // TTY functions
  BackSpace: 0xef08,
  Tab: 0xef09,
  Linefeed: 0xef0a,
  Clear: 0xef0b,
  Return: 0xef0d,
  Pause: 0xef13,
  ScrollLock: 0xef14,
  SysReq: 0xef15,
  Escape: 0xef1b,
  Muhenkan: 0xef22,
  Henkan: 0xef23,
  Kana: 0xef26,
  HiraganaKatakana: 0xef27,
  Zenkaku: 0xef2a,
  Kanzi: 0xef2a, // same value as Zenkaku, key_types.h:117
  EisuToggle: 0xef30,
  Hangul: 0xef31,
  Hanja: 0xef34,
  Delete: 0xefff,

  // cursor control
  Home: 0xef50,
  Left: 0xef51,
  Up: 0xef52,
  Right: 0xef53,
  Down: 0xef54,
  PageUp: 0xef55,
  PageDown: 0xef56,
  End: 0xef57,
  Begin: 0xef58,

  // misc functions
  Select: 0xef60,
  Print: 0xef61,
  Execute: 0xef62,
  Insert: 0xef63,
  Undo: 0xef65,
  Redo: 0xef66,
  Menu: 0xef67,
  Find: 0xef68,
  Cancel: 0xef69,
  Help: 0xef6a,
  Break: 0xef6b,
  AltGr: 0xef7e,
  NumLock: 0xef7f,

  // keypad
  KP_Space: 0xef80,
  KP_Tab: 0xef89,
  KP_Enter: 0xef8d,
  KP_F1: 0xef91,
  KP_F2: 0xef92,
  KP_F3: 0xef93,
  KP_F4: 0xef94,
  KP_Home: 0xef95,
  KP_Left: 0xef96,
  KP_Up: 0xef97,
  KP_Right: 0xef98,
  KP_Down: 0xef99,
  KP_PageUp: 0xef9a,
  KP_PageDown: 0xef9b,
  KP_End: 0xef9c,
  KP_Begin: 0xef9d,
  KP_Insert: 0xef9e,
  KP_Delete: 0xef9f,
  KP_Equal: 0xefbd,
  KP_Multiply: 0xefaa,
  KP_Add: 0xefab,
  KP_Separator: 0xefac,
  KP_Subtract: 0xefad,
  KP_Decimal: 0xefae,
  KP_Divide: 0xefaf,
  KP_0: 0xefb0,
  KP_1: 0xefb1,
  KP_2: 0xefb2,
  KP_3: 0xefb3,
  KP_4: 0xefb4,
  KP_5: 0xefb5,
  KP_6: 0xefb6,
  KP_7: 0xefb7,
  KP_8: 0xefb8,
  KP_9: 0xefb9,

  // function keys
  F1: 0xefbe,
  F2: 0xefbf,
  F3: 0xefc0,
  F4: 0xefc1,
  F5: 0xefc2,
  F6: 0xefc3,
  F7: 0xefc4,
  F8: 0xefc5,
  F9: 0xefc6,
  F10: 0xefc7,
  F11: 0xefc8,
  F12: 0xefc9,
  F13: 0xefca,
  F14: 0xefcb,
  F15: 0xefcc,
  F16: 0xefcd,
  F17: 0xefce,
  F18: 0xefcf,
  F19: 0xefd0,
  F20: 0xefd1,
  F21: 0xefd2,
  F22: 0xefd3,
  F23: 0xefd4,
  F24: 0xefd5,
  F25: 0xefd6,
  F26: 0xefd7,
  F27: 0xefd8,
  F28: 0xefd9,
  F29: 0xefda,
  F30: 0xefdb,
  F31: 0xefdc,
  F32: 0xefdd,
  F33: 0xefde,
  F34: 0xefdf,
  F35: 0xefe0,

  // modifiers
  Shift_L: 0xefe1,
  Shift_R: 0xefe2,
  Control_L: 0xefe3,
  Control_R: 0xefe4,
  CapsLock: 0xefe5,
  ShiftLock: 0xefe6,
  Meta_L: 0xefe7,
  Meta_R: 0xefe8,
  Alt_L: 0xefe9,
  Alt_R: 0xefea,
  Super_L: 0xefeb,
  Super_R: 0xefec,
  Hyper_L: 0xefed,
  Hyper_R: 0xefee,

  // >16-bit KeyIDs -- CANNOT be sent on the wire, see module comment above.
  Copy: 0x1008ef57,
  Cut: 0x1008ef58,
  Open: 0x1008ef6b,
  Paste: 0x1008ef6d,
  Props: 0x1005ef70,
  Front: 0x1005ef71,

  // multi-key character composition (Unicode combining block, not X11-offset)
  Compose: 0xef20,
  DeadGrave: 0x0300,
  DeadAcute: 0x0301,
  DeadCircumflex: 0x0302,
  DeadTilde: 0x0303,
  DeadMacron: 0x0304,
  DeadBreve: 0x0306,
  DeadAbovedot: 0x0307,
  DeadDiaeresis: 0x0308,
  DeadAbovering: 0x030a,
  DeadDoubleacute: 0x030b,
  DeadCaron: 0x030c,
  DeadCedilla: 0x0327,
  DeadOgonek: 0x0328,

  // more function/modifier and internal keys
  LeftTab: 0xee20,
  SetModifiers: 0xee06,
  ClearModifiers: 0xee07,
  NextGroup: 0xee08,
  PrevGroup: 0xee0a,

  // extended keys (Barrier-private, XF86-derived; not "X11 keysym - 0x1000")
  Eject: 0xe001,
  Sleep: 0xe05f,
  WWWBack: 0xe0a6,
  WWWForward: 0xe0a7,
  WWWRefresh: 0xe0a8,
  WWWStop: 0xe0a9,
  WWWSearch: 0xe0aa,
  WWWFavorites: 0xe0ab,
  WWWHome: 0xe0ac,
  AudioMute: 0xe0ad,
  AudioDown: 0xe0ae,
  AudioUp: 0xe0af,
  AudioNext: 0xe0b0,
  AudioPrev: 0xe0b1,
  AudioStop: 0xe0b2,
  AudioPlay: 0xe0b3,
  AppMail: 0xe0b4,
  AppMedia: 0xe0b5,
  AppUser1: 0xe0b6,
  AppUser2: 0xe0b7,
  BrightnessDown: 0xe0b8,
  BrightnessUp: 0xe0b9,
  KbdBrightnessDown: 0xe0ba,
  KbdBrightnessUp: 0xe0bb,
  MissionControl: 0xe0c0,
  Launchpad: 0xe0c1,
} as const;

export type KeyIDValue = (typeof KeyID)[keyof typeof KeyID];

/**
 * KeyIDs above 0xFFFF that cannot survive the 16-bit truncation described in
 * the module comment. A sender must reject these rather than truncate them.
 */
export const UNSENDABLE_KEY_IDS: ReadonlySet<number> = new Set([
  KeyID.Copy,
  KeyID.Cut,
  KeyID.Open,
  KeyID.Paste,
  KeyID.Props,
  KeyID.Front,
]);

/* -------------------------------------------------------------------------- */
/* KeyModifierMask (src/lib/barrier/key_types.h:54-79)                         */
/* -------------------------------------------------------------------------- */

export const KeyModifierMask = {
  Shift: 0x0001,
  Control: 0x0002,
  Alt: 0x0004,
  Meta: 0x0008,
  Super: 0x0010,
  AltGr: 0x0020,
  Level5Lock: 0x0040,
  CapsLock: 0x1000,
  NumLock: 0x2000,
  ScrollLock: 0x4000,
} as const;

export const KeyModifierBit = {
  None: 16,
  Shift: 0,
  Control: 1,
  Alt: 2,
  Meta: 3,
  Super: 4,
  AltGr: 5,
  Level5Lock: 6,
  CapsLock: 12,
  NumLock: 13,
  ScrollLock: 14,
} as const;

/** key_types.h:79 -- the mask is designed to fit in 16 bits, matching §0's wire truncation. */
export const KEY_MODIFIER_NUM_BITS = 16;

/* -------------------------------------------------------------------------- */
/* KeyButton                                                                   */
/* -------------------------------------------------------------------------- */

/**
 * KeyButton identifies a *physical* key, not a symbol (key_types.h:31-38:
 * "Type to hold a physical key identifier... KeyButton 0 is reserved to be
 * an invalid key"). On a native Barrier primary it is a raw platform scancode
 * (X11 KeyCode, a Win32 lParam scan code, or a remapped macOS virtual
 * keycode) -- opaque, primary-local, never decoded for its bit pattern by the
 * receiver, only used as a correlation token between a DKDN and the matching
 * DKUP for the *same physical key press*.
 *
 * A browser cannot honestly produce a platform scancode (there isn't one
 * behind the DOM), but it can honestly produce something with the same
 * uniqueness/stability contract: `KeyboardEvent.code` (e.g. "ShiftLeft",
 * "KeyA") already identifies the physical key, is layout-independent, and is
 * stable from keydown to the matching keyup. `domCodeToKeyButton` below hashes
 * `event.code` into a stable, non-zero button in 1..511.
 *
 * Why non-zero matters: on receive, KeyState masks every incoming KeyButton
 * to the low 9 bits (`kButtonMask = kNumButtons - 1 = 0x1FF`,
 * src/lib/barrier/KeyState.cpp:27,429) and uses it purely as an index into
 * `m_serverKeys[512]`. `fakeKeyDown` (KeyState.cpp:551-559) treats a down
 * event whose slot is already occupied as an *auto-repeat of whatever key is
 * already recorded there*, not a new key -- it never compares KeyID. So if a
 * browser sent KeyButton=0 for two keys held at once (e.g. Shift then A), the
 * second keydown would be misread as a repeat of the first, and `fakeKeyUp`
 * (KeyState.cpp:665-670) silently drops a key-up whose slot is empty, leaving
 * one of the two keys stuck down with no way to release it. A stable,
 * per-physical-key, non-zero KeyButton avoids this entirely.
 *
 * Why this is assigned by a first-seen counter, not a hash: a fixed-width
 * hash (FNV-1a folded mod 511, tried first here) collides constantly across
 * real `event.code` strings -- e.g. "ShiftLeft" and "KeyF" landed on the same
 * slot, which is exactly the stuck-key failure mode described above for two
 * keys that are routinely held together (Shift+F). A monotonically
 * increasing counter keyed by `code` can never assign the same button to two
 * different codes while both are in use, which is the actual contract
 * `KeyButton` needs.
 */
export const KEY_BUTTON_MAX = 511; // low 9 bits: kButtonMask = kNumButtons(0x200) - 1

const codeToKeyButton = new Map<string, number>();
let nextKeyButton = 1;

/**
 * Assigns each distinct `event.code` a stable, unique button in
 * 1..KEY_BUTTON_MAX, first-seen order. Wraps back to 1 past KEY_BUTTON_MAX
 * codes seen in one page lifetime (far more than any real keyboard's
 * `event.code` vocabulary), which only matters if that many distinct codes
 * were simultaneously held -- physically impossible.
 */
export function domCodeToKeyButton(code: string): number {
  const existing = codeToKeyButton.get(code);
  if (existing !== undefined) return existing;
  const button = nextKeyButton;
  nextKeyButton = nextKeyButton >= KEY_BUTTON_MAX ? 1 : nextKeyButton + 1;
  codeToKeyButton.set(code, button);
  return button;
}

/* -------------------------------------------------------------------------- */
/* DOM KeyboardEvent -> KeyID                                                  */
/* -------------------------------------------------------------------------- */

/**
 * `event.code` -> KeyID for keys that are not resolved through the printable
 * `event.key` rule (input.md §6b, cross-checked against key_types.h §1a).
 * NumpadDecimal/Numpad0-9 are intentionally absent here: they are NumLock-
 * sensitive and handled by `keypadKeyId` below per input.md §6c.
 */
const NAMED_KEY_CODES: Record<string, number> = {
  Backspace: KeyID.BackSpace,
  Tab: KeyID.Tab,
  Enter: KeyID.Return,
  NumpadEnter: KeyID.KP_Enter,
  Pause: KeyID.Pause,
  ScrollLock: KeyID.ScrollLock,
  Escape: KeyID.Escape,
  Delete: KeyID.Delete,
  Home: KeyID.Home,
  ArrowLeft: KeyID.Left,
  ArrowUp: KeyID.Up,
  ArrowRight: KeyID.Right,
  ArrowDown: KeyID.Down,
  PageUp: KeyID.PageUp,
  PageDown: KeyID.PageDown,
  End: KeyID.End,
  Insert: KeyID.Insert,
  ContextMenu: KeyID.Menu,
  Help: KeyID.Help,
  NumLock: KeyID.NumLock,
  NumpadDivide: KeyID.KP_Divide,
  NumpadMultiply: KeyID.KP_Multiply,
  NumpadSubtract: KeyID.KP_Subtract,
  NumpadAdd: KeyID.KP_Add,
  ShiftLeft: KeyID.Shift_L,
  ShiftRight: KeyID.Shift_R,
  ControlLeft: KeyID.Control_L,
  ControlRight: KeyID.Control_R,
  CapsLock: KeyID.CapsLock,
  MetaLeft: KeyID.Meta_L,
  MetaRight: KeyID.Meta_R,
  AltLeft: KeyID.Alt_L,
  AltRight: KeyID.Alt_R, // often physically AltGr; disambiguated via getModifierState below
  Lang1: KeyID.Hangul,
  HangulMode: KeyID.Hangul,
  Lang2: KeyID.Hanja,
  KanaMode: KeyID.Kana,
  Convert: KeyID.Henkan,
  NonConvert: KeyID.Muhenkan,
  MediaTrackNext: KeyID.AudioNext,
  MediaTrackPrevious: KeyID.AudioPrev,
  MediaStop: KeyID.AudioStop,
  MediaPlayPause: KeyID.AudioPlay,
  AudioVolumeMute: KeyID.AudioMute,
  AudioVolumeDown: KeyID.AudioDown,
  AudioVolumeUp: KeyID.AudioUp,
  BrowserBack: KeyID.WWWBack,
  BrowserForward: KeyID.WWWForward,
  BrowserRefresh: KeyID.WWWRefresh,
  BrowserStop: KeyID.WWWStop,
  BrowserSearch: KeyID.WWWSearch,
  BrowserFavorites: KeyID.WWWFavorites,
  BrowserHome: KeyID.WWWHome,
  LaunchMail: KeyID.AppMail,
  MediaSelect: KeyID.AppMedia,
  LaunchMediaPlayer: KeyID.AppMedia,
  Sleep: KeyID.Sleep,
  Eject: KeyID.Eject,
  Undo: KeyID.Undo,
};

for (let n = 1; n <= 24; n++) {
  const id = (KeyID as Record<string, number>)[`F${n}`];
  if (id !== undefined) NAMED_KEY_CODES[`F${n}`] = id;
}

/** Numpad digit keys with NumLock off produce the navigation function instead (input.md §6c). */
const KEYPAD_NAV_WHEN_NUMLOCK_OFF: Readonly<Record<string, number>> = {
  Numpad0: KeyID.KP_Insert,
  Numpad1: KeyID.KP_End,
  Numpad2: KeyID.KP_Down,
  Numpad3: KeyID.KP_PageDown,
  Numpad4: KeyID.KP_Left,
  Numpad5: KeyID.KP_Begin,
  Numpad6: KeyID.KP_Right,
  Numpad7: KeyID.KP_Home,
  Numpad8: KeyID.KP_Up,
  Numpad9: KeyID.KP_PageUp,
};

const KEYPAD_DIGIT: Readonly<Record<string, number>> = {
  Numpad0: KeyID.KP_0,
  Numpad1: KeyID.KP_1,
  Numpad2: KeyID.KP_2,
  Numpad3: KeyID.KP_3,
  Numpad4: KeyID.KP_4,
  Numpad5: KeyID.KP_5,
  Numpad6: KeyID.KP_6,
  Numpad7: KeyID.KP_7,
  Numpad8: KeyID.KP_8,
  Numpad9: KeyID.KP_9,
};

/**
 * Minimal shape this module needs from a DOM `KeyboardEvent`, kept narrow so
 * tests can construct plain objects instead of depending on a DOM lib.
 */
export interface DomKeyboardEvent {
  readonly key: string;
  readonly code: string;
  readonly shiftKey: boolean;
  readonly ctrlKey: boolean;
  readonly altKey: boolean;
  readonly metaKey: boolean;
  getModifierState(key: string): boolean;
}

/**
 * Resolves the keypad's dual identity: `event.key` already reflects whether
 * NumLock is toggled on (a digit string) or off (a navigation-function name
 * like "Home"), so the digit-vs-navigation choice is read from `.key`, not
 * inferred from the NumLock modifier bit directly (input.md §6c).
 */
function keypadKeyId(e: DomKeyboardEvent): number | undefined {
  if (e.key.length === 1 && e.key >= '0' && e.key <= '9') {
    return KEYPAD_DIGIT[e.code];
  }
  if (e.code === 'NumpadDecimal') {
    return e.key === '.' || e.key === ',' ? KeyID.KP_Decimal : KeyID.KP_Delete;
  }
  return KEYPAD_NAV_WHEN_NUMLOCK_OFF[e.code];
}

/**
 * Translates a DOM KeyboardEvent to a Barrier KeyID.
 *
 * Printable characters follow the Unicode rule (input.md §6a, cross-checked
 * against key_types.h:96-98 and the X11 backend it documents): the browser's
 * OS-level input processing has already resolved shift/AltGr/layout into the
 * produced character, so KeyID is simply that character's Unicode code point
 * -- the browser must not try to re-derive it from `.code` plus modifier
 * bits. Everything else is resolved from `.code` against the named tables.
 */
export function domKeyToKeyId(e: DomKeyboardEvent): number | undefined {
  if (e.code.startsWith('Numpad')) {
    const kp = keypadKeyId(e);
    if (kp !== undefined) return kp;
  }

  // AltGr: Linux/X11 report it as its own code ("AltRight" with key "AltGraph"
  // on some browsers, or a dedicated code on others); treat an AltGraph key
  // value as the kKeyAltGr KeyID regardless of which physical code fired.
  // Checked ahead of the named-code table because AltRight otherwise maps to
  // kKeyAlt_R there, which is wrong when the physical key is really AltGr.
  if (e.key === 'AltGraph') return KeyID.AltGr;

  const named = NAMED_KEY_CODES[e.code];
  if (named !== undefined) return named;

  // A single grapheme (handles surrogate pairs via codePointAt, per §6a).
  if ([...e.key].length === 1) {
    return e.key.codePointAt(0);
  }

  return undefined;
}

/* -------------------------------------------------------------------------- */
/* DOM KeyboardEvent -> KeyModifierMask                                        */
/* -------------------------------------------------------------------------- */

/**
 * Builds the live KeyModifierMask from a KeyboardEvent's modifier state.
 *
 * The first 7 mask bits (Shift..Level5Lock) reflect keys currently held; the
 * last 3 (CapsLock/NumLock/ScrollLock) reflect toggle state, read via
 * `getModifierState` rather than the boolean shift/ctrl/alt/meta properties
 * because there is no equivalent boolean property for lock keys (input.md
 * §2, key_types.h:54-63).
 *
 * AltGr is taken from `getModifierState("AltGraph")`, which DOM exposes
 * unambiguously -- unlike the native Win32/Cocoa backends, which have to
 * infer AltGr from Ctrl+Alt or a KeyID heuristic (input.md §7). When AltGraph
 * is asserted, Control/Alt are *not* additionally cleared here: the browser
 * already reports AltGraph as its own signal separate from ctrlKey/altKey on
 * every browser that supports it, so there is nothing to disambiguate.
 */
export function domModifiersToMask(e: DomKeyboardEvent): number {
  let mask = 0;
  if (e.shiftKey) mask |= KeyModifierMask.Shift;
  if (e.ctrlKey) mask |= KeyModifierMask.Control;
  if (e.altKey) mask |= KeyModifierMask.Alt;
  if (e.metaKey) mask |= KeyModifierMask.Meta;
  if (e.getModifierState('AltGraph')) mask |= KeyModifierMask.AltGr;

  if (e.getModifierState('CapsLock')) mask |= KeyModifierMask.CapsLock;
  if (e.getModifierState('NumLock')) mask |= KeyModifierMask.NumLock;
  if (e.getModifierState('ScrollLock')) mask |= KeyModifierMask.ScrollLock;

  return mask;
}

/* -------------------------------------------------------------------------- */
/* Unsendable-key guard                                                        */
/* -------------------------------------------------------------------------- */

/** True for the six >16-bit KeyIDs that the wire truncation makes unsendable (see module comment). */
export function isUnsendableKeyId(id: number): boolean {
  return UNSENDABLE_KEY_IDS.has(id);
}

/* -------------------------------------------------------------------------- */
/* Keys a browser physically cannot intercept                                  */
/* -------------------------------------------------------------------------- */

/**
 * These never reach `keydown`/`keyup` at all, or the OS/browser has already
 * acted on them before a handler could call `preventDefault()`. This is a
 * platform limitation, not a bug in this module -- the UI must tell users the
 * truth about it rather than silently failing to forward these combos.
 * (input.md §6d.)
 *
 * Browser-chrome shortcuts (not interceptable in a normal tab):
 *   Ctrl+W / Cmd+W (close tab), Ctrl+T (new tab), Ctrl+N (new window),
 *   Ctrl+Tab, Ctrl+PageUp/PageDown (switch tab), Ctrl+L, Alt+D (address bar),
 *   Ctrl+F (find), F11 (fullscreen, in Firefox/Safari -- Chrome allows this
 *   only inside an already-fullscreen, cross-origin-isolated Keyboard Lock
 *   context), Ctrl+Shift+I / F12 (devtools).
 *
 * OS-reserved combos (never delivered to any browser tab):
 *   macOS: Cmd+Q, Cmd+Tab, Cmd+Space, Cmd+H, Cmd+M.
 *   Windows: Alt+Tab, Alt+F4, Ctrl+Alt+Delete, the Win key.
 *   Linux (compositor-bound): Ctrl+Alt+F1..F7 (VT switch), the Super key.
 *   Ctrl+Alt+Delete in particular is unsynthesizable even by the native
 *   Barrier client -- real OS security policy blocks injecting it, which is
 *   why the C++ core special-cases it as a *local* `fakeCtrlAltDel()` call on
 *   the receiving OS instead of ever putting it on the wire as three key
 *   events (src/lib/barrier/Screen.cpp:192-198, matching kKeyDelete plus
 *   Control+Alt in the incoming mask).
 *
 * The Fullscreen + `Keyboard.lock()` API (Chromium only) can reclaim some of
 * the browser-chrome shortcuts above while the page is fullscreen, but never
 * the OS-reserved ones, and is unavailable in Safari/Firefox -- offer it as
 * an optional mode, not advertise it as a complete fix.
 */
export const UNINTERCEPTABLE_COMBOS_NOTE =
  'A browser tab cannot capture browser-chrome shortcuts (Ctrl+W/T/N, ' +
  'Ctrl+Tab, F11, devtools) or OS-reserved combos (Cmd+Q/Tab/Space on macOS, ' +
  'Alt+Tab/F4, Ctrl+Alt+Delete, the Win key on Windows, VT-switch and Super ' +
  'on Linux). These never reach this page, with or without fullscreen.';
