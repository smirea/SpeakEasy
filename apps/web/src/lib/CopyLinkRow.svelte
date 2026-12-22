<script lang="ts">
  import { celebrate } from "@whimsical-icons/lucide-svelte/runtime";
  import { Check, Copy } from "@whimsical-icons/lucide-svelte";

  let {
    url,
    label = "Copy",
    divided = false,
    onError,
  }: {
    url: string;
    label?: string;
    divided?: boolean;
    onError?: () => void;
  } = $props();

  let button = $state<HTMLButtonElement>();
  let copied = $state(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const displayLink = $derived(url.replace(/^https?:\/\//, ""));

  export async function copy() {
    if (!url) return false;
    try {
      await navigator.clipboard.writeText(url);
      copied = true;
      if (button) celebrate(button);
      clearTimeout(timer);
      timer = setTimeout(() => (copied = false), 1600);
      return true;
    } catch {
      onError?.();
      return false;
    }
  }

  $effect(() => () => clearTimeout(timer));
</script>

<button
  bind:this={button}
  type="button"
  class="copy-row"
  class:divided
  class:copied
  onclick={() => void copy()}
>
  <span class="url truncate">{displayLink}</span>
  <span class="action">
    {#if copied}<Check size={13}/>Copied{:else}<Copy size={13}/>{label}{/if}
  </span>
</button>

<style>
  .copy-row {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    padding: 4px 6px;
    border-radius: 7px;
    color: var(--dim);
    transition: background-color 115ms, color 115ms;
  }
  .copy-row.divided {
    margin-top: 9px;
    padding: 5px 7px;
    border-top: 1px solid var(--line);
  }
  .copy-row:hover, .copy-row:focus-visible {
    background: var(--soft);
    color: var(--ink);
  }
  .copy-row.copied {
    background: var(--accent-soft);
    color: var(--accent);
  }
  .url {
    flex: 1;
    min-width: 0;
    font: 11px/1.35 var(--mono);
    color: var(--muted);
  }
  .copy-row.copied .url {
    color: var(--accent);
  }
  .action {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    flex: none;
    font-size: 11.5px;
    font-weight: 560;
    color: var(--accent);
  }
  @media (prefers-reduced-motion: no-preference) {
    .copy-row:active { scale: 0.98; transition-duration: 65ms; }
  }
</style>
