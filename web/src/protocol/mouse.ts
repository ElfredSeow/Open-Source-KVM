/*
 * Open-Source-KVM -- browser console
 *
 * ButtonID constants and the DOM pointer/wheel -> Barrier mouse translation.
 *
 * Authoritative sources: src/lib/barrier/mouse_types.h:27-44 (ButtonID),
 * src/lib/barrier/protocol_types.h:233-236 (kMsgDMouseWheel convention).
 */

/* -------------------------------------------------------------------------- */
/* ButtonID (src/lib/barrier/mouse_types.h:27-44)                              */
/* -------------------------------------------------------------------------- */

export const ButtonID = {
  None: 0,
  Left: 1,
  Middle: 2,
  Right: 3,
  Extra0: 4, // "mouse button 4"
  Extra1: 5, // "mouse button 5"
} as const;

/** mouse_types.h:44 */
export const NUM_BUTTON_IDS = 6;

/*
 * mouse_types.h:40-41 also defines kMacButtonRight=2, kMacButtonMiddle=3 --
 * raw Carbon button numbers that OSXScreen::mapBarrierButtonToMac /
 * mapMacButtonToBarrier translate to/from the canonical ButtonID above. That
 * remapping is purely internal to the macOS backend and never appears on the
 * wire, so it has no counterpart here: a browser only ever needs to speak the
 * canonical ButtonID values.
 */

/**
 * DOM `MouseEvent.button` / `PointerEvent.button` numbering (0=left,
 * 1=middle, 2=right, 3=back, 4=forward) puts middle and right in the opposite
 * order from Barrier's ButtonID (1=left, 2=middle, 3=right) -- the wire value
 * is simply the DOM value plus 1, but that "plus 1" silently swaps which
 * physical button is 2 vs 3, which is exactly the kind of thing worth a named
 * function rather than an inline `+ 1` at every call site.
 */
export function domButtonToButtonId(domButton: number): number | undefined {
  switch (domButton) {
    case 0: return ButtonID.Left;
    case 1: return ButtonID.Middle;
    case 2: return ButtonID.Right;
    case 3: return ButtonID.Extra0;
    case 4: return ButtonID.Extra1;
    default: return undefined;
  }
}

/* -------------------------------------------------------------------------- */
/* Wheel                                                                       */
/* -------------------------------------------------------------------------- */

/**
 * One notch/tick of a traditional mouse wheel, per the wire comment at
 * protocol_types.h:233-236: "the delta should be +120 for one tick forward
 * (away from the user) or right and -120 for one tick backward (toward the
 * user) or left." 120 matches the Win32 WHEEL_DELTA constant and the X11
 * primary backend's button-4/5/6/7 wheel events (XWindowsScreen.cpp:1539-1551),
 * which is why the protocol bakes in this unscaled constant rather than a
 * normalized -1..1 value.
 */
export const WHEEL_TICK = 120;

/** DOM_DELTA_* constants from the WheelEvent spec (deltaMode). */
export const DELTA_MODE = {
  PIXEL: 0,
  LINE: 1,
  PAGE: 2,
} as const;

/**
 * Converts one axis of a DOM wheel delta to Barrier wheel units.
 *
 * DESIGN, not sourced from the C++ repo (there is no browser wheel event on
 * that side to calibrate against): the wire only fixes the *tick size*
 * (120) and the *sign convention*; how many DOM pixels make up one tick is a
 * browser/OS/device heuristic. ~100-120px is the traditional one-notch
 * distance most desktop browsers report for a non-precision mouse wheel, so
 * pixel deltas are scaled against 100px per tick; LINE deltas are taken as
 * one line ~= one tick; PAGE deltas as one page ~= 20 ticks. Treat the pixel
 * scale factor as a tunable, not a protocol constant.
 */
export function toBarrierWheelUnits(delta: number, deltaMode: number): number {
  switch (deltaMode) {
    case DELTA_MODE.LINE:
      return Math.round(delta * WHEEL_TICK);
    case DELTA_MODE.PAGE:
      return Math.round(delta * WHEEL_TICK * 20);
    case DELTA_MODE.PIXEL:
    default:
      return Math.round(delta * (WHEEL_TICK / 100));
  }
}

export interface DomWheelEvent {
  readonly deltaX: number;
  readonly deltaY: number;
  readonly deltaMode: number;
}

/**
 * Converts a DOM WheelEvent to a Barrier (xDelta, yDelta) pair.
 *
 * X keeps the DOM sign (positive deltaX already means "scroll right", which
 * matches the wire's "+120 ... or right"). Y is negated: DOM `deltaY > 0`
 * means the wheel rotated toward the user / content scrolls down (the
 * ordinary "scroll down" gesture), while the wire's `+yDelta` means "forward,
 * away from the user" -- the opposite sense, per protocol_types.h:233-236.
 */
export function domWheelToBarrier(e: DomWheelEvent): { dx: number; dy: number } {
  return {
    dx: toBarrierWheelUnits(e.deltaX, e.deltaMode),
    dy: -toBarrierWheelUnits(e.deltaY, e.deltaMode),
  };
}
