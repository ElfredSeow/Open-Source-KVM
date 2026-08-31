import { describe, expect, it } from 'vitest';

import {
  KEY_BUTTON_MAX,
  KeyID,
  KeyModifierBit,
  KeyModifierMask,
  domCodeToKeyButton,
  domKeyToKeyId,
  domModifiersToMask,
  isUnsendableKeyId,
  type DomKeyboardEvent,
} from '../src/protocol/keys.js';
import {
  ButtonID,
  DELTA_MODE,
  NUM_BUTTON_IDS,
  WHEEL_TICK,
  domButtonToButtonId,
  domWheelToBarrier,
  toBarrierWheelUnits,
} from '../src/protocol/mouse.js';

/**
 * Builds a minimal DomKeyboardEvent. `mods` supplies whatever
 * `getModifierState` should answer true for; everything else defaults false.
 */
function kbEvent(
  key: string,
  code: string,
  opts: {
    shiftKey?: boolean;
    ctrlKey?: boolean;
    altKey?: boolean;
    metaKey?: boolean;
    mods?: readonly string[];
  } = {},
): DomKeyboardEvent {
  const mods = new Set(opts.mods ?? []);
  return {
    key,
    code,
    shiftKey: opts.shiftKey ?? false,
    ctrlKey: opts.ctrlKey ?? false,
    altKey: opts.altKey ?? false,
    metaKey: opts.metaKey ?? false,
    getModifierState: (k: string) => mods.has(k),
  };
}

describe('KeyID table (spot-check against src/lib/barrier/key_types.h)', () => {
  const cases: Array<[keyof typeof KeyID, number]> = [
    ['None', 0x0000],
    ['BackSpace', 0xef08],
    ['Tab', 0xef09],
    ['Return', 0xef0d],
    ['Escape', 0xef1b],
    ['Delete', 0xefff],
    ['Left', 0xef51],
    ['Up', 0xef52],
    ['Right', 0xef53],
    ['Down', 0xef54],
    ['Home', 0xef50],
    ['End', 0xef57],
    ['AltGr', 0xef7e],
    ['NumLock', 0xef7f],
    ['KP_0', 0xefb0],
    ['KP_9', 0xefb9],
    ['KP_Enter', 0xef8d],
    ['F1', 0xefbe],
    ['F12', 0xefc9],
    ['F35', 0xefe0],
    ['Shift_L', 0xefe1],
    ['Shift_R', 0xefe2],
    ['Control_L', 0xefe3],
    ['Control_R', 0xefe4],
    ['CapsLock', 0xefe5],
    ['Meta_L', 0xefe7],
    ['Alt_L', 0xefe9],
    ['Alt_R', 0xefea],
    ['Super_L', 0xefeb],
    ['Copy', 0x1008ef57],
    ['Cut', 0x1008ef58],
    ['Open', 0x1008ef6b],
    ['Paste', 0x1008ef6d],
    ['Props', 0x1005ef70],
    ['Front', 0x1005ef71],
    ['DeadGrave', 0x0300],
    ['DeadAcute', 0x0301],
    ['DeadOgonek', 0x0328],
    ['Eject', 0xe001],
    ['MissionControl', 0xe0c0],
    ['Launchpad', 0xe0c1],
  ];

  it.each(cases)('%s == 0x%s', (name, expected) => {
    expect(KeyID[name]).toBe(expected);
  });

  it('Kanzi shares Zenkaku\'s value (key_types.h:117)', () => {
    expect(KeyID.Kanzi).toBe(KeyID.Zenkaku);
    expect(KeyID.Kanzi).toBe(0xef2a);
  });

  it('every value is a non-negative integer', () => {
    for (const [name, value] of Object.entries(KeyID)) {
      expect(Number.isInteger(value), name).toBe(true);
      expect(value, name).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('KeyModifierMask / KeyModifierBit (key_types.h:54-79)', () => {
  it('has the exact mask values', () => {
    expect(KeyModifierMask.Shift).toBe(0x0001);
    expect(KeyModifierMask.Control).toBe(0x0002);
    expect(KeyModifierMask.Alt).toBe(0x0004);
    expect(KeyModifierMask.Meta).toBe(0x0008);
    expect(KeyModifierMask.Super).toBe(0x0010);
    expect(KeyModifierMask.AltGr).toBe(0x0020);
    expect(KeyModifierMask.Level5Lock).toBe(0x0040);
    expect(KeyModifierMask.CapsLock).toBe(0x1000);
    expect(KeyModifierMask.NumLock).toBe(0x2000);
    expect(KeyModifierMask.ScrollLock).toBe(0x4000);
  });

  it('every mask equals 1 << its bit index', () => {
    expect(KeyModifierMask.Shift).toBe(1 << KeyModifierBit.Shift);
    expect(KeyModifierMask.Control).toBe(1 << KeyModifierBit.Control);
    expect(KeyModifierMask.Alt).toBe(1 << KeyModifierBit.Alt);
    expect(KeyModifierMask.Meta).toBe(1 << KeyModifierBit.Meta);
    expect(KeyModifierMask.Super).toBe(1 << KeyModifierBit.Super);
    expect(KeyModifierMask.AltGr).toBe(1 << KeyModifierBit.AltGr);
    expect(KeyModifierMask.Level5Lock).toBe(1 << KeyModifierBit.Level5Lock);
    expect(KeyModifierMask.CapsLock).toBe(1 << KeyModifierBit.CapsLock);
    expect(KeyModifierMask.NumLock).toBe(1 << KeyModifierBit.NumLock);
    expect(KeyModifierMask.ScrollLock).toBe(1 << KeyModifierBit.ScrollLock);
  });

  it('all mask values fit in 16 bits, matching the wire truncation', () => {
    for (const value of Object.values(KeyModifierMask)) {
      expect(value).toBeLessThan(0x10000);
    }
  });
});

describe('isUnsendableKeyId', () => {
  it('flags exactly the six >16-bit KeyIDs', () => {
    for (const id of [KeyID.Copy, KeyID.Cut, KeyID.Open, KeyID.Paste, KeyID.Props, KeyID.Front]) {
      expect(isUnsendableKeyId(id)).toBe(true);
    }
  });

  it('does not flag ordinary 16-bit-or-smaller KeyIDs', () => {
    expect(isUnsendableKeyId(KeyID.BackSpace)).toBe(false);
    expect(isUnsendableKeyId(KeyID.F1)).toBe(false);
    expect(isUnsendableKeyId(0x0041)).toBe(false);
    expect(isUnsendableKeyId(KeyID.Undo)).toBe(false); // 0xEF65, easy to confuse with the >16-bit block
  });
});

describe('domKeyToKeyId: printable characters (Unicode rule)', () => {
  it('maps a plain letter to its code point', () => {
    expect(domKeyToKeyId(kbEvent('a', 'KeyA'))).toBe('a'.codePointAt(0));
  });

  it('maps the shifted variant to the shifted character, not the base key', () => {
    // Barrier wants what the key *produces*; the browser already resolved
    // Shift, so KeyID must be 'A' (0x41), not 'a' (0x61).
    expect(domKeyToKeyId(kbEvent('A', 'KeyA', { shiftKey: true }))).toBe(0x41);
  });

  it('maps a non-ASCII BMP character by code point', () => {
    expect(domKeyToKeyId(kbEvent('é', 'Quote'))).toBe(0x00e9);
    expect(domKeyToKeyId(kbEvent('€', 'KeyE', { altKey: true }))).toBe(0x20ac);
  });

  it('maps an astral (surrogate-pair) character via codePointAt, not charCodeAt', () => {
    // U+1F600 GRINNING FACE, encoded as a UTF-16 surrogate pair in .key.
    const emoji = String.fromCodePoint(0x1f600);
    expect(domKeyToKeyId(kbEvent(emoji, 'Unidentified'))).toBe(0x1f600);
  });
});

describe('domKeyToKeyId: named special keys', () => {
  it.each([
    ['Backspace', KeyID.BackSpace],
    ['Tab', KeyID.Tab],
    ['Enter', KeyID.Return],
    ['Escape', KeyID.Escape],
    ['Delete', KeyID.Delete],
    ['Home', KeyID.Home],
    ['ArrowLeft', KeyID.Left],
    ['ArrowUp', KeyID.Up],
    ['ArrowRight', KeyID.Right],
    ['ArrowDown', KeyID.Down],
    ['PageUp', KeyID.PageUp],
    ['PageDown', KeyID.PageDown],
    ['End', KeyID.End],
    ['Insert', KeyID.Insert],
    ['ContextMenu', KeyID.Menu],
    ['NumLock', KeyID.NumLock],
    ['NumpadDivide', KeyID.KP_Divide],
    ['NumpadMultiply', KeyID.KP_Multiply],
    ['NumpadSubtract', KeyID.KP_Subtract],
    ['NumpadAdd', KeyID.KP_Add],
    ['NumpadEnter', KeyID.KP_Enter],
    ['F1', KeyID.F1],
    ['F12', KeyID.F12],
  ])('code=%s -> KeyID 0x%s', (code, expected) => {
    // .key value here is deliberately not the printable character, to prove
    // resolution goes through .code for these, not a stray printable branch.
    expect(domKeyToKeyId(kbEvent('irrelevant-key-value', code))).toBe(expected);
  });

  it('maps left/right modifier variants distinctly', () => {
    expect(domKeyToKeyId(kbEvent('Shift', 'ShiftLeft'))).toBe(KeyID.Shift_L);
    expect(domKeyToKeyId(kbEvent('Shift', 'ShiftRight'))).toBe(KeyID.Shift_R);
    expect(domKeyToKeyId(kbEvent('Control', 'ControlLeft'))).toBe(KeyID.Control_L);
    expect(domKeyToKeyId(kbEvent('Control', 'ControlRight'))).toBe(KeyID.Control_R);
    expect(domKeyToKeyId(kbEvent('Alt', 'AltLeft'))).toBe(KeyID.Alt_L);
    expect(domKeyToKeyId(kbEvent('Meta', 'MetaLeft'))).toBe(KeyID.Meta_L);
    expect(domKeyToKeyId(kbEvent('Meta', 'MetaRight'))).toBe(KeyID.Meta_R);
    expect(KeyID.Shift_L).not.toBe(KeyID.Shift_R);
  });
});

describe('domKeyToKeyId: keypad with/without NumLock', () => {
  it('maps a numpad digit to KP_n when NumLock is on (event.key is the digit)', () => {
    expect(domKeyToKeyId(kbEvent('7', 'Numpad7'))).toBe(KeyID.KP_7);
    expect(domKeyToKeyId(kbEvent('0', 'Numpad0'))).toBe(KeyID.KP_0);
  });

  it('maps the same physical key to its navigation KeyID when NumLock is off', () => {
    expect(domKeyToKeyId(kbEvent('Home', 'Numpad7'))).toBe(KeyID.KP_Home);
    expect(domKeyToKeyId(kbEvent('End', 'Numpad1'))).toBe(KeyID.KP_End);
    expect(domKeyToKeyId(kbEvent('ArrowDown', 'Numpad2'))).toBe(KeyID.KP_Down);
    expect(domKeyToKeyId(kbEvent('PageDown', 'Numpad3'))).toBe(KeyID.KP_PageDown);
    expect(domKeyToKeyId(kbEvent('ArrowLeft', 'Numpad4'))).toBe(KeyID.KP_Left);
    expect(domKeyToKeyId(kbEvent('Clear', 'Numpad5'))).toBe(KeyID.KP_Begin);
    expect(domKeyToKeyId(kbEvent('ArrowRight', 'Numpad6'))).toBe(KeyID.KP_Right);
    expect(domKeyToKeyId(kbEvent('ArrowUp', 'Numpad8'))).toBe(KeyID.KP_Up);
    expect(domKeyToKeyId(kbEvent('PageUp', 'Numpad9'))).toBe(KeyID.KP_PageUp);
    expect(domKeyToKeyId(kbEvent('Insert', 'Numpad0'))).toBe(KeyID.KP_Insert);
  });

  it('resolves NumpadDecimal to KP_Decimal or KP_Delete based on .key', () => {
    expect(domKeyToKeyId(kbEvent('.', 'NumpadDecimal'))).toBe(KeyID.KP_Decimal);
    expect(domKeyToKeyId(kbEvent(',', 'NumpadDecimal'))).toBe(KeyID.KP_Decimal);
    expect(domKeyToKeyId(kbEvent('Delete', 'NumpadDecimal'))).toBe(KeyID.KP_Delete);
  });

  it('decides digit-vs-navigation from .key, not by hardcoding on .code alone', () => {
    // Same .code, different .key -> different KeyID: proves the branch is
    // keyed off event.key, exactly as input.md §6c requires.
    const numLockOn = domKeyToKeyId(kbEvent('4', 'Numpad4'));
    const numLockOff = domKeyToKeyId(kbEvent('ArrowLeft', 'Numpad4'));
    expect(numLockOn).toBe(KeyID.KP_4);
    expect(numLockOff).toBe(KeyID.KP_Left);
    expect(numLockOn).not.toBe(numLockOff);
  });
});

describe('domKeyToKeyId: AltGr', () => {
  it('maps an AltGraph key value to kKeyAltGr regardless of the physical code', () => {
    expect(domKeyToKeyId(kbEvent('AltGraph', 'AltRight'))).toBe(KeyID.AltGr);
  });

  it('falls back to the AltRight named-code mapping when .key is not AltGraph', () => {
    // Some layouts/browsers report AltRight's .key as "Alt", not "AltGraph".
    expect(domKeyToKeyId(kbEvent('Alt', 'AltRight'))).toBe(KeyID.Alt_R);
  });
});

describe('domKeyToKeyId: unresolvable input', () => {
  it('returns undefined for a multi-character, non-modifier .key with no code mapping', () => {
    expect(domKeyToKeyId(kbEvent('SomeUnknownVendorKey', 'Unidentified'))).toBeUndefined();
  });
});

describe('domModifiersToMask', () => {
  it('sets live modifier bits from the boolean event properties', () => {
    const e = kbEvent('a', 'KeyA', { shiftKey: true, ctrlKey: true });
    const mask = domModifiersToMask(e);
    expect(mask & KeyModifierMask.Shift).toBe(KeyModifierMask.Shift);
    expect(mask & KeyModifierMask.Control).toBe(KeyModifierMask.Control);
    expect(mask & KeyModifierMask.Alt).toBe(0);
    expect(mask & KeyModifierMask.Meta).toBe(0);
  });

  it('sets AltGr from getModifierState("AltGraph"), independent of altKey/ctrlKey', () => {
    const e = kbEvent('e', 'KeyE', { mods: ['AltGraph'] });
    const mask = domModifiersToMask(e);
    expect(mask & KeyModifierMask.AltGr).toBe(KeyModifierMask.AltGr);
    expect(mask & KeyModifierMask.Alt).toBe(0);
    expect(mask & KeyModifierMask.Control).toBe(0);
  });

  it('sets the lock bits from toggle state, not from the boolean modifier properties', () => {
    const e = kbEvent('a', 'KeyA', { mods: ['CapsLock', 'NumLock', 'ScrollLock'] });
    const mask = domModifiersToMask(e);
    expect(mask & KeyModifierMask.CapsLock).toBe(KeyModifierMask.CapsLock);
    expect(mask & KeyModifierMask.NumLock).toBe(KeyModifierMask.NumLock);
    expect(mask & KeyModifierMask.ScrollLock).toBe(KeyModifierMask.ScrollLock);
  });

  it('produces 0 for a bare keystroke with nothing held or toggled', () => {
    expect(domModifiersToMask(kbEvent('a', 'KeyA'))).toBe(0);
  });

  it('combines live and lock bits correctly (Shift+A while CapsLock is on)', () => {
    const e = kbEvent('A', 'KeyA', { shiftKey: true, mods: ['CapsLock'] });
    const mask = domModifiersToMask(e);
    expect(mask).toBe(KeyModifierMask.Shift | KeyModifierMask.CapsLock);
  });
});

describe('domCodeToKeyButton', () => {
  it('is never zero (0 is the reserved "invalid" KeyButton)', () => {
    for (const code of ['KeyA', 'ShiftLeft', 'Numpad7', '', 'F1', 'AltRight', 'Space']) {
      expect(domCodeToKeyButton(code)).not.toBe(0);
    }
  });

  it('stays within the low-9-bit range the receiver actually uses', () => {
    for (const code of ['KeyA', 'ShiftLeft', 'ControlRight', 'Numpad7', 'F12', 'Escape']) {
      const button = domCodeToKeyButton(code);
      expect(button).toBeGreaterThanOrEqual(1);
      expect(button).toBeLessThanOrEqual(KEY_BUTTON_MAX);
    }
  });

  it('is stable: the same code always hashes to the same button', () => {
    expect(domCodeToKeyButton('KeyQ')).toBe(domCodeToKeyButton('KeyQ'));
  });

  it('gives different codes different buttons in the common case (Shift vs A)', () => {
    // This exact pair is the one called out in the module doc as the failure
    // mode to avoid, so it must not collide.
    expect(domCodeToKeyButton('ShiftLeft')).not.toBe(domCodeToKeyButton('KeyA'));
  });

  it('never collides across the full standard KeyboardEvent.code vocabulary', () => {
    // Regression test for a real bug: an FNV-1a-mod-511 hash (the original
    // implementation) collided ShiftLeft with KeyF, among others -- exactly
    // the "two keys held at once share a KeyButton" failure the module doc
    // warns about. A previous version of this suite only checked one pair
    // (ShiftLeft vs KeyA) and would have passed with that hash still broken.
    const codes = [
      'Escape', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7',
      'Digit8', 'Digit9', 'Digit0', 'Minus', 'Equal', 'Backspace', 'Tab',
      'KeyQ', 'KeyW', 'KeyE', 'KeyR', 'KeyT', 'KeyY', 'KeyU', 'KeyI', 'KeyO', 'KeyP',
      'BracketLeft', 'BracketRight', 'Enter', 'ControlLeft',
      'KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG', 'KeyH', 'KeyJ', 'KeyK', 'KeyL',
      'Semicolon', 'Quote', 'Backquote', 'ShiftLeft', 'Backslash',
      'KeyZ', 'KeyX', 'KeyC', 'KeyV', 'KeyB', 'KeyN', 'KeyM',
      'Comma', 'Period', 'Slash', 'ShiftRight', 'NumpadMultiply', 'AltLeft', 'Space',
      'CapsLock', 'F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9', 'F10', 'F11', 'F12',
      'NumLock', 'ScrollLock', 'Numpad7', 'Numpad8', 'Numpad9', 'NumpadSubtract',
      'Numpad4', 'Numpad5', 'Numpad6', 'NumpadAdd', 'Numpad1', 'Numpad2', 'Numpad3',
      'Numpad0', 'NumpadDecimal', 'IntlBackslash', 'NumpadEnter', 'ControlRight',
      'NumpadDivide', 'AltRight', 'Home', 'ArrowUp', 'PageUp', 'ArrowLeft', 'ArrowRight',
      'End', 'ArrowDown', 'PageDown', 'Insert', 'Delete', 'MetaLeft', 'MetaRight',
      'ContextMenu',
    ];
    const seen = new Map<number, string>();
    for (const code of codes) {
      const button = domCodeToKeyButton(code);
      const prior = seen.get(button);
      expect(prior, `${code} collided with ${prior ?? '<none>'} at button ${button}`).toBeUndefined();
      seen.set(button, code);
    }
  });

  it('is unaffected by call order: a code queried later still keeps its first-assigned button', () => {
    const before = domCodeToKeyButton('KeyQ');
    domCodeToKeyButton('KeyZ');
    domCodeToKeyButton('Digit1');
    const after = domCodeToKeyButton('KeyQ');
    expect(after).toBe(before);
  });
});

describe('ButtonID (mouse_types.h:27-44)', () => {
  it('has the exact wire values', () => {
    expect(ButtonID.None).toBe(0);
    expect(ButtonID.Left).toBe(1);
    expect(ButtonID.Middle).toBe(2);
    expect(ButtonID.Right).toBe(3);
    expect(ButtonID.Extra0).toBe(4);
    expect(ButtonID.Extra1).toBe(5);
    expect(NUM_BUTTON_IDS).toBe(6);
  });
});

describe('domButtonToButtonId: DOM-vs-Barrier ordering', () => {
  it('maps DOM 0 (left) to ButtonID.Left', () => {
    expect(domButtonToButtonId(0)).toBe(ButtonID.Left);
  });

  it('maps DOM 1 (middle) to ButtonID.Middle, not Right', () => {
    // This is the ordering gotcha called out in the task: DOM's 1 is the
    // middle button, and Barrier's 2 (not 1) is middle.
    expect(domButtonToButtonId(1)).toBe(ButtonID.Middle);
    expect(domButtonToButtonId(1)).not.toBe(ButtonID.Right);
  });

  it('maps DOM 2 (right) to ButtonID.Right, not Middle', () => {
    expect(domButtonToButtonId(2)).toBe(ButtonID.Right);
    expect(domButtonToButtonId(2)).not.toBe(ButtonID.Middle);
  });

  it('maps DOM 3/4 (back/forward) to Extra0/Extra1', () => {
    expect(domButtonToButtonId(3)).toBe(ButtonID.Extra0);
    expect(domButtonToButtonId(4)).toBe(ButtonID.Extra1);
  });

  it('returns undefined for an out-of-range DOM button', () => {
    expect(domButtonToButtonId(5)).toBeUndefined();
    expect(domButtonToButtonId(-1)).toBeUndefined();
  });
});

describe('toBarrierWheelUnits', () => {
  it('scales a pixel delta against ~100px per tick', () => {
    expect(toBarrierWheelUnits(100, DELTA_MODE.PIXEL)).toBe(WHEEL_TICK);
    expect(toBarrierWheelUnits(50, DELTA_MODE.PIXEL)).toBe(60);
    expect(toBarrierWheelUnits(0, DELTA_MODE.PIXEL)).toBe(0);
  });

  it('treats one line as one tick', () => {
    expect(toBarrierWheelUnits(1, DELTA_MODE.LINE)).toBe(WHEEL_TICK);
    expect(toBarrierWheelUnits(3, DELTA_MODE.LINE)).toBe(3 * WHEEL_TICK);
  });

  it('treats one page as 20 ticks', () => {
    expect(toBarrierWheelUnits(1, DELTA_MODE.PAGE)).toBe(20 * WHEEL_TICK);
  });

  it('preserves sign', () => {
    expect(toBarrierWheelUnits(-100, DELTA_MODE.PIXEL)).toBe(-WHEEL_TICK);
    expect(toBarrierWheelUnits(-1, DELTA_MODE.LINE)).toBe(-WHEEL_TICK);
  });

  it('falls back to the pixel scale for an unrecognised deltaMode', () => {
    expect(toBarrierWheelUnits(100, 99)).toBe(WHEEL_TICK);
  });
});

describe('domWheelToBarrier: sign convention and axis handling', () => {
  it('negates deltaY: DOM scroll-down becomes a negative (toward-user) Barrier delta', () => {
    const { dy } = domWheelToBarrier({ deltaX: 0, deltaY: 100, deltaMode: DELTA_MODE.PIXEL });
    expect(dy).toBe(-WHEEL_TICK);
  });

  it('a DOM scroll-up (negative deltaY) becomes a positive (away-from-user) Barrier delta', () => {
    const { dy } = domWheelToBarrier({ deltaX: 0, deltaY: -100, deltaMode: DELTA_MODE.PIXEL });
    expect(dy).toBe(WHEEL_TICK);
  });

  it('keeps deltaX sign as-is: DOM right becomes Barrier right', () => {
    const { dx } = domWheelToBarrier({ deltaX: 100, deltaY: 0, deltaMode: DELTA_MODE.PIXEL });
    expect(dx).toBe(WHEEL_TICK);
  });

  it('handles a diagonal scroll with independent axis conversion', () => {
    const { dx, dy } = domWheelToBarrier({ deltaX: -50, deltaY: 200, deltaMode: DELTA_MODE.PIXEL });
    expect(dx).toBe(-60);
    expect(dy).toBe(-2 * WHEEL_TICK);
  });

  it('applies the same sign flip and scale across all three deltaModes', () => {
    const pixel = domWheelToBarrier({ deltaX: 0, deltaY: 100, deltaMode: DELTA_MODE.PIXEL });
    const line = domWheelToBarrier({ deltaX: 0, deltaY: 1, deltaMode: DELTA_MODE.LINE });
    const page = domWheelToBarrier({ deltaX: 0, deltaY: 1, deltaMode: DELTA_MODE.PAGE });
    expect(pixel.dy).toBe(-WHEEL_TICK);
    expect(line.dy).toBe(-WHEEL_TICK);
    expect(page.dy).toBe(-20 * WHEEL_TICK);
  });
});
