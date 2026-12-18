<script lang="ts">
  import type { Drawing } from "./art.ts";
  import { illustration } from "./player.ts";

  let {
    draw, size, strokeWidth = 2, color = "currentColor", fill = "none", busy = false, active = false,
  }: {
    draw: Drawing;
    size: number;
    strokeWidth?: number;
    color?: string;
    fill?: string;
    busy?: boolean;
    active?: boolean | "selected";
  } = $props();
</script>

<svg data-icon data-icon-active={active || undefined} aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" {fill}
  {color} stroke="currentColor" stroke-width={strokeWidth} stroke-linecap="round" stroke-linejoin="round"
  {@attach illustration(draw, 12, busy)}></svg>
