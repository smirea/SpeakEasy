import { tick } from "svelte";

export async function scrollToMessage(options: {
  seq: number;
  container: () => HTMLElement | undefined;
  oldest: () => number | undefined;
  canLoadEarlier: () => boolean;
  loadEarlier: () => Promise<void>;
  highlight?: boolean;
  beforeScroll?: () => void;
}) {
  const { seq, container, oldest, canLoadEarlier, loadEarlier, highlight = true, beforeScroll } = options;
  while (canLoadEarlier()) {
    const first = oldest();
    if (!first || first <= seq) break;
    await loadEarlier();
    if (oldest() === first) break;
  }
  await tick();
  const target = container()?.querySelector<HTMLElement>("#m" + seq);
  if (!target) return false;
  beforeScroll?.();
  target.scrollIntoView({ block: "center" });
  if (highlight) {
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    target.animate(
      [{ backgroundColor: "var(--accent-soft)" }, { backgroundColor: "var(--accent-soft)", offset: 0.6 }, {}],
      { duration: 850, easing: reduced ? "steps(1,end)" : "linear" },
    );
  }
  return true;
}
