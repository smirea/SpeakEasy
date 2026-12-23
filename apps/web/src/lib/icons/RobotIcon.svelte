<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { illustration } from "@whimsical-icons/lucide-svelte/runtime";
  import { Robot } from "./identity.ts";

  let { size, visor }: { size: number; visor: string } = $props();
</script>

<svg data-icon aria-hidden="true" width={size} height={size} viewBox="0 0 32 32" fill="currentColor"
  style:--visor={visor} {@attach illustration(Robot, 16)} {@attach feedback()}></svg>
