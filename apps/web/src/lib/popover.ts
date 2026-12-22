// A native popover keeps the menu above clipped scroll areas and gives Feedback
// a separate hit-test layer. Older browsers retain the in-place positioning.
export function popover(panel: HTMLElement) {
  if (!panel.showPopover || !CSS.supports("width", "anchor-size(width)")) {
    panel.setAttribute("data-icon-menu", "");
    return;
  }
  panel.popover = "manual";
  try {
    if (!panel.matches(":popover-open")) panel.showPopover();
  } catch {
    panel.removeAttribute("popover");
    panel.setAttribute("data-icon-menu", "");
  }
}
