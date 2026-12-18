import { onMount } from "svelte";

export function mobileViewport() {
  const visible = $state({ keyboard: false, top: "0px", height: "100dvh" });
  onMount(() => {
    const viewport = window.visualViewport;
    const touch = matchMedia("(any-pointer:coarse)");
    let width = innerWidth;
    let fullHeight = innerHeight;
    function fit() {
      if (viewport && viewport.scale !== 1) return;
      // Safari shrinks the visual viewport. Android can resize the whole page.
      // Keep a baseline for this orientation and ignore small toolbar changes.
      if (innerWidth !== width) {
        width = innerWidth;
        fullHeight = innerHeight;
      }
      const height = viewport?.height ?? innerHeight;
      fullHeight = Math.max(fullHeight, innerHeight);
      visible.keyboard = touch.matches && fullHeight - height > 120;
      visible.top = (viewport?.offsetTop ?? 0) + "px";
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
