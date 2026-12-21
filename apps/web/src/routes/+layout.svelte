<script lang="ts">
  import { onMount } from "svelte";
  import { goto } from "$app/navigation";
  import { setupFeedbackEngine } from "@stefan.inc/feedback-engine/svelte";
  import { QueryClient, QueryClientProvider } from "@tanstack/svelte-query";
  import "./layout.css";

  let { children } = $props();

  onMount(() => {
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
      navigator.serviceWorker?.removeEventListener("message", onSwMessage);
      engine.destroy();
    };
  });

  const queryClient = new QueryClient();
</script>

<QueryClientProvider client={queryClient}>
  {@render children()}
</QueryClientProvider>
