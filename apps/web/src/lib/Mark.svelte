<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { Bubbles } from "./icons/identity.ts";
  import { illustration } from "@whimsical-icons/lucide-svelte/runtime";

  let { size, label }: { size: number; label?: string } = $props();
</script>

<svg data-icon width={size} height={size} viewBox="7 7 50 50" role={label ? "img" : undefined}
  aria-label={label} aria-hidden={!label} {@attach feedback()} {@attach illustration(Bubbles, 32)}></svg>
