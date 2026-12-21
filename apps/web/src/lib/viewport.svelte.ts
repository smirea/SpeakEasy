import { useActive } from "./activity.svelte.ts";

export function mobileViewport() {
  const visible = $state({ keyboard: false, top: 0, height: "100dvh" });
  const isActive = useActive();
  $effect(() => {
    if (!isActive()) {
      visible.keyboard = false;
      return;
    }
    const viewport = window.visualViewport;
    const touch = matchMedia("(any-pointer:coarse)");
    let width = innerWidth;
    let fullHeight = innerHeight;
    function fit() {
      if (viewport && Math.abs(viewport.scale - 1) > 0.01) return;
      // Safari shrinks the visual viewport. Android can resize the whole page.
      // Keep a baseline for this orientation and reset when resizing outside text input.
      const editing = !!document.activeElement?.matches("input,textarea,[contenteditable],iframe");
      if (innerWidth !== width || (!editing && innerHeight < fullHeight)) {
        width = innerWidth;
        fullHeight = innerHeight;
      }
      const height = viewport?.height ?? innerHeight;
      fullHeight = Math.max(fullHeight, innerHeight);
      visible.keyboard = touch.matches && editing && fullHeight - height > 120;
      visible.top = viewport?.offsetTop ?? 0;
      visible.height = height + "px";
    }
    fit();
    window.addEventListener("resize", fit);
    viewport?.addEventListener("resize", fit);
    viewport?.addEventListener("scroll", fit);
    return () => {
      window.removeEventListener("resize", fit);
      viewport?.removeEventListener("resize", fit);
      viewport?.removeEventListener("scroll", fit);
    };
  });
  return visible;
}
