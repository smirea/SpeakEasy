<script lang="ts">
  import { onMount } from "svelte";
  import { goto } from "$app/navigation";
  import { setupFeedbackEngine } from "@stefan.inc/feedback-engine/svelte";
  import { QueryClient, QueryClientProvider } from "@tanstack/svelte-query";
  import { onForget } from "#lib/api.ts";
  import { reloadOnReturn } from "#lib/app-update.ts";
  import ErrorCard from "#lib/ErrorCard.svelte";
  import { extractErrorDetails, type ErrorDetails } from "#lib/errorDetails.ts";
  import { lastEventId } from "#lib/sentry.ts";
  import { hoverTips } from "#lib/touchTip.ts";
  import { isStaleChunkError, reloadingForNewBuild, triggerStaleBuildReload } from "#lib/stale-build.ts";
  import "./layout.css";

  let { children } = $props();
  let runtimeError = $state.raw<ErrorDetails | null>(null);

  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        gcTime: 24 * 60 * 60 * 1000,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
      },
    },
  });

  function showRuntimeError(error: unknown) {
    if (reloadingForNewBuild()) return;
    if (isStaleChunkError(error) && triggerStaleBuildReload()) return;
    const details = extractErrorDetails(error, location.href);
    if (/ResizeObserver loop/i.test(details.message)) return;
    const eventId = lastEventId();
    runtimeError = { ...details, ...(eventId ? { eventId } : {}) };
  }

  onMount(() => {
    const stopReload = reloadOnReturn(), stopTips = hoverTips(document);
    const stopForget = onForget(() => queryClient.clear());
    const engine = setupFeedbackEngine({
      app: "SpeakEasy",
      procrastimate: { project: "Feedback", section: "SpeakEasy" },
    });
    const onSwMessage = (event: MessageEvent) => {
      if (event.data?.type === "navigate" && typeof event.data.url === "string" && event.data.url.startsWith("/")) {
        void goto(event.data.url);
      }
    };
    const onWindowError = (event: ErrorEvent) => {
      showRuntimeError(event.error ?? event.message);
    };
    const onUnhandledRejection = (event: PromiseRejectionEvent) => {
      showRuntimeError(event.reason);
    };
    navigator.serviceWorker?.addEventListener("message", onSwMessage);
    window.addEventListener("error", onWindowError);
    window.addEventListener("unhandledrejection", onUnhandledRejection);
    return () => {
      stopReload();
      stopTips();
      stopForget();
      navigator.serviceWorker?.removeEventListener("message", onSwMessage);
      window.removeEventListener("error", onWindowError);
      window.removeEventListener("unhandledrejection", onUnhandledRejection);
      engine.destroy();
    };
  });
</script>

<QueryClientProvider client={queryClient}>
  {@render children()}
</QueryClientProvider>
{#if runtimeError}
  <ErrorCard details={runtimeError} overlay dismiss={() => (runtimeError = null)}/>
{/if}
