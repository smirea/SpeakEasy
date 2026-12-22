<script lang="ts">
  import { page } from "$app/state";
  import ErrorCard from "#lib/ErrorCard.svelte";
  import { extractErrorDetails } from "#lib/errorDetails.ts";

  const details = $derived(
    extractErrorDetails(
      page.error ?? { message: "Unexpected error" },
      page.error?.url ?? page.url?.href,
    ),
  );
  const fullDetails = $derived({
    ...details,
    ...(page.error?.eventId ? { eventId: page.error.eventId } : {}),
  });
</script>

<svelte:head><title>{page.status} · SpeakEasy</title></svelte:head>
<ErrorCard details={fullDetails} status={page.status} showHome/>
