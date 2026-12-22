<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { Check, Copy, RefreshCw, X } from "@whimsical-icons/lucide-svelte";
  import { formatErrorReport, type ErrorDetails } from "./errorDetails.ts";
  import Mark from "./Mark.svelte";

  let {
    details,
    status,
    title,
    overlay = false,
    showHome = false,
    dismiss,
  }: {
    details: ErrorDetails;
    status?: number;
    title?: string;
    overlay?: boolean;
    showHome?: boolean;
    dismiss?: () => void;
  } = $props();

  let copied = $state(false);
  let copyTimer: ReturnType<typeof setTimeout> | undefined;

  const release = __SENTRY_TARGET__?.release;
  const heading = $derived(title ?? (details.name && details.name !== "Error" ? details.name : "Something went wrong"));
  const report = $derived(formatErrorReport(details, { status, build: __BUILD__, release }));

  async function copyDetails() {
    try {
      await navigator.clipboard.writeText(report);
      copied = true;
      clearTimeout(copyTimer);
      copyTimer = setTimeout(() => (copied = false), 2000);
    } catch {
      /* Clipboard access may be blocked; the details stay selectable on screen. */
    }
  }

  $effect(() => () => clearTimeout(copyTimer));
</script>

{#if overlay}
  <section
    class="overlay-card"
    role="alert"
    aria-label="Application error details"
    {@attach feedback("ErrorOverlay", () => ({ status: status ?? details.status, name: details.name, hasStack: !!details.stack }))}
  >
    <div class="head">
      <div class="meta">
        {#if status ?? details.status}<span class="badge">{status ?? details.status}</span>{/if}
        <h2 class="truncate">{heading}</h2>
      </div>
      {#if dismiss}
        <button class="icon tiny" aria-label="Dismiss error" onclick={dismiss}><X size={15}/></button>
      {/if}
    </div>
    <p class="message">{details.message}</p>
    <pre class="details">{report}</pre>
    <div class="actions">
      <button class="btn primary" onclick={() => location.reload()}><RefreshCw size={14}/>Reload</button>
      <button class="btn" onclick={copyDetails}>
        {#if copied}<Check size={14}/>Copied{:else}<Copy size={14}/>Copy details{/if}
      </button>
    </div>
  </section>
{:else}
  <main
    class="screen"
    role="alert"
    {@attach feedback("ErrorPage", () => ({ status: status ?? details.status, name: details.name, hasStack: !!details.stack, eventId: details.eventId }))}
  >
    <div class="card">
      <div class="brand">
        <Mark size={36} label="SpeakEasy"/>
        {#if status ?? details.status}<span class="badge">{status ?? details.status}</span>{/if}
      </div>
      <h1>{heading}</h1>
      <p class="message">{details.message}</p>
      <pre class="details">{report}</pre>
      <div class="actions">
        <button class="btn primary" onclick={() => location.reload()}><RefreshCw size={15}/>Reload</button>
        <button class="btn" onclick={copyDetails}>
          {#if copied}<Check size={15}/>Copied{:else}<Copy size={15}/>Copy details{/if}
        </button>
        {#if showHome}
          <a class="btn" href="/">Open SpeakEasy</a>
        {/if}
      </div>
    </div>
  </main>
{/if}

<style>
  .screen {
    display: grid;
    place-items: center;
    min-height: 100dvh;
    height: 100dvh;
    overflow: auto;
    padding: 24px 16px;
    background: var(--surface);
    color: var(--ink);
  }
  .card {
    display: flex;
    flex-direction: column;
    gap: 14px;
    width: min(680px, 100%);
    padding: 24px;
    border-radius: 16px;
    border: 1px solid var(--line);
    background: var(--side);
    box-shadow: var(--shadow);
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .badge {
    display: inline-flex;
    align-items: center;
    padding: 3px 9px;
    border-radius: 999px;
    font: 620 12px/1.3 var(--mono);
    color: var(--danger);
    background: color-mix(in srgb, var(--danger) 15%, transparent);
    border: 1px solid color-mix(in srgb, var(--danger) 35%, transparent);
  }
  h1 {
    font-family: var(--display);
    font-size: 22px;
    font-weight: 600;
    line-height: 1.25;
  }
  h2 {
    font-size: 14px;
    font-weight: 640;
  }
  .message {
    color: var(--danger);
    font-size: 14px;
    line-height: 1.5;
    overflow-wrap: anywhere;
  }
  .details {
    margin: 0;
    padding: 12px 14px;
    border-radius: 10px;
    border: 1px solid var(--line);
    background: var(--surface);
    color: var(--dim);
    font: 12px/1.55 var(--mono);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    overflow: auto;
    max-height: min(44dvh, 360px);
    user-select: text;
    -webkit-user-select: text;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
  }
  .overlay-card {
    position: fixed;
    right: 16px;
    bottom: max(16px, env(safe-area-inset-bottom));
    z-index: 40;
    display: flex;
    flex-direction: column;
    gap: 10px;
    width: min(480px, calc(100vw - 32px));
    padding: 14px 16px;
    border-radius: 14px;
    border: 1px solid color-mix(in srgb, var(--danger) 42%, var(--line));
    background: var(--side);
    color: var(--ink);
    box-shadow: var(--shadow);
  }
  .overlay-card .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .overlay-card .meta {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }
  .overlay-card .message {
    font-size: 13px;
  }
  .overlay-card .details {
    max-height: 220px;
    font-size: 11.5px;
    padding: 10px 12px;
  }
  @media (max-width: 600px) {
    .card {
      padding: 18px;
    }
    .overlay-card {
      left: 12px;
      right: 12px;
      width: auto;
    }
  }
</style>
