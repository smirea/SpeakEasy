import { updated } from "$app/state";
import { on } from "svelte/events";

/** Coming back after this long reloads into a newer version. Sooner, the notice leaves it to the person. */
const awayMs = 30 * 60_000;

let holds = 0;
/** Keeps the page from reloading by itself while it has something a reload would lose. Returns the release. */
export function holdReload() {
  holds++;
  return () => {
    holds--;
  };
}

/** Reloads into a new version when someone returns to a tab they left a while ago. */
export function reloadOnReturn() {
  let left = document.hasFocus() ? 0 : Date.now();
  // Focus inside a card's frame blurs the window too, but the document keeps it.
  const leave = () => {
    if (!left && (document.hidden || !document.hasFocus())) left = Date.now();
  };
  const back = async () => {
    if (document.hidden) return leave();
    if (!document.hasFocus()) return;
    const away = left && Date.now() - left;
    left = 0;
    if (away < awayMs || !(await updated.check())) return;
    if (!holds && !document.querySelector("dialog[open]")) location.reload();
  };
  const stops = [on(window, "blur", leave), on(window, "focus", back), on(document, "visibilitychange", back)];
  return () => stops.forEach(stop => stop());
}
