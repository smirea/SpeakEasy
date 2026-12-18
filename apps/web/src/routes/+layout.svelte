<script lang="ts">
  import { onMount } from "svelte";
  import { setupFeedbackEngine } from "@stefan.inc/feedback-engine/svelte";
  import { QueryClient, QueryClientProvider } from "@tanstack/svelte-query";
  import { setupIconMotion } from "#lib/iconMotion.ts";
  import "./layout.css";

  let { children } = $props();
  const browser = typeof window !== "undefined";

  onMount(setupIconMotion);
  onMount(() => {
    const engine = setupFeedbackEngine({
      app: "SpeakEasy",
      procrastimate: { project: "Feedback", section: "SpeakEasy" },
    });
    return () => engine.destroy();
  });

  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        enabled: browser,
      },
    },
  });
</script>

<QueryClientProvider client={queryClient}>
  {@render children()}
</QueryClientProvider>
