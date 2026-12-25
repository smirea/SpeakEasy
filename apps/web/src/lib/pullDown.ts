import { on } from "svelte/events";

/** Makes this the handle of a sheet that came from below: the sheet follows the finger, and closes when let go far enough down. */
export const pullDown = (close: () => void) => (handle: HTMLElement) => {
  const sheet = handle.closest<HTMLElement>("aside, dialog")!;
  let from: { id: number; x: number; y: number } | undefined, held = false, pull = 0;
  function settle() {
    from = undefined;
    held = false;
    pull = 0;
    sheet.style.transition = sheet.style.translate = "";
  }
  const ends = [
    on(handle, "pointerdown", event => {
      if (!event.isPrimary || event.button !== 0) return;
      from = { id: event.pointerId, x: event.clientX, y: event.clientY };
    }),
    // A fast drag can leave the handle before the first move. Capture only after it turns downward.
    on(window, "pointermove", event => {
      if (from?.id !== event.pointerId) return;
      if (!event.buttons) return settle();
      const by = event.clientY - from.y;
      if (!held) {
        // Taps and sideways scrolling stay with what is on the handle.
        if (by < 6 || by < Math.abs(event.clientX - from.x)) return;
        held = true;
        handle.setPointerCapture(event.pointerId);
        sheet.style.transition = "none";
      }
      pull = Math.max(0, by);
      sheet.style.translate = `0 ${pull}px`;
    }),
    on(window, "pointerup", event => {
      if (from?.id !== event.pointerId) return;
      const closes = pull > 90;
      settle();
      if (closes) close();
    }),
    on(window, "pointercancel", event => { if (from?.id === event.pointerId) settle(); }),
  ];
  return () => {
    for (const end of ends) end();
    settle();
  };
};
