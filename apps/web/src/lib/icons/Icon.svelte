<script lang="ts">
  import { part, pose, type Drawing } from "./art.ts";
  import { register, zoom } from "./player.ts";

  let {
    draw, size, strokeWidth = 2, color = "currentColor", fill = "none", busy = false, active = false,
  }: {
    draw: Drawing;
    size: number;
    strokeWidth?: number;
    color?: string;
    fill?: string;
    busy?: boolean;
    active?: boolean;
  } = $props();

  function mount(svg: SVGSVGElement) {
    const lens = part(svg, "g");
    const paint = draw(part(lens, "g"));
    const stop = register(svg, state => {
      pose(lens, { sx: zoom(state) });
      paint(state);
    }, busy);
    return () => {
      stop();
      lens.remove();
    };
  }
</script>

<svg data-icon data-icon-active={active || undefined} aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" {fill}
  {color} stroke="currentColor" stroke-width={strokeWidth} stroke-linecap="round" stroke-linejoin="round"
  {@attach mount}></svg>
