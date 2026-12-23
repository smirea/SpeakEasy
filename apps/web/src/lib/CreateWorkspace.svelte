<script lang="ts" module>
  export const tripDetail = "A shared itinerary, lists to vote on, and one currency for every price.";
</script>

<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import type { Session } from "@repo/shared";
  import { account, errorText, request } from "./api.ts";
  import Switch from "./Switch.svelte";

  let { done }: { done: (session: Session, opened?: string) => Promise<void> } = $props();
  let name = $state("");
  let trip = $state(false);
  let busy = $state(false);
  let error = $state("");

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    busy = true;
    error = "";
    try {
      const next = await account("create", { name });
      // The workspace is there either way, and its settings have the same switch.
      if (trip) await request(`/api/w/${next.opened}/features`, { trip }).catch(() => {});
      await done(next, next.opened);
    } catch (err) {
      error = errorText(err);
    } finally {
      busy = false;
    }
  }
</script>

<form class="stack" onsubmit={submit} {@attach feedback(undefined, () => ({ trip, busy }))}>
  <label class="label">Workspace name<input class="field" required maxlength="60" placeholder="e.g. Summer in Lisbon" bind:value={name}/></label>
  <Switch title="Plan a trip here" detail={tripDetail} checked={trip} change={next=>trip=next}/>
  <button class="btn primary" disabled={busy || !name.trim()}>Create workspace</button>
  {#if error}<div class="error" role="alert">{error}</div>{/if}
</form>
