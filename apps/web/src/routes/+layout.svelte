<script lang="ts">
  import { onMount } from "svelte";
  import { goto } from "$app/navigation";
  import { setupFeedbackEngine } from "@stefan.inc/feedback-engine/svelte";
  import { QueryClient, QueryClientProvider } from "@tanstack/svelte-query";
  import { onForget } from "#lib/api.ts";
  import "./layout.css";

  let { children } = $props();

  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        gcTime: 24 * 60 * 60 * 1000,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
      },
    },
  });

  onMount(() => {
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
    navigator.serviceWorker?.addEventListener("message", onSwMessage);
    return () => {
      stopForget();
      navigator.serviceWorker?.removeEventListener("message", onSwMessage);
      engine.destroy();
    };
  });
</script>

<QueryClientProvider client={queryClient}>
  {@render children()}
</QueryClientProvider>
