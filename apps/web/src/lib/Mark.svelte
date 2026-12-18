<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";

  let { size, label }: { size: number; label?: string } = $props();
</script>

<svg data-motion="mark" width={size} height={size} viewBox="7 7 50 50" role={label ? "img" : undefined}
  aria-label={label} aria-hidden={!label} {@attach feedback()}>
  <use href="/mark.svg#bubbles"/>
</svg>
