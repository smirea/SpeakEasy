<script lang="ts">
  import { onMount } from "svelte";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import type { Session, Space } from "@repo/shared";
  import { errorText, request, remember } from "./api.ts";
  import Modal from "./Modal.svelte";

  let { close, current, session }: { close: () => void; current?: string; session: Session } = $props();
  let spaces = $state<Space[]>([]);
  let selected = $state<Space>();
  let busy = $state(true);
  let error = $state("");

  async function load() {
    busy = true;
    error = "";
    try {
      spaces = await request<Space[]>("/api/account/manage-workspaces", {});
    } catch (err) {
      error = errorText(err);
    } finally {
      busy = false;
    }
  }

  onMount(() => {
    void load();
  });

  async function remove(space: Space) {
    if (busy) return;
    busy = true;
    error = "";
    try {
      spaces = await request<Space[]>("/api/account/delete-workspace", { id: space.id, slug: space.slug });
      selected = undefined;
      if (session.spaces.some(item => item.id === space.id)) {
        remember("session", { ...session, spaces: session.spaces.filter(item => item.id !== space.id) });
        if (current === space.id) location.replace("/");
        else location.reload();
        return;
      }
      busy = false;
    } catch (err) {
      error = errorText(err);
      busy = false;
    }
  }
</script>

<Modal title={selected ? "Delete workspace?" : "Manage workspaces"} {close}>
  <div class="stack" {@attach feedback(undefined, () => ({ count: spaces.length, confirming: !!selected, busy }))}>
    {#if selected}
      {@const space = selected}
      <p>This permanently deletes <strong>{space.name}</strong> (/{space.slug}) for everyone, including all messages, files and pages.</p>
      <div class="row">
        <button class="btn" disabled={busy} onclick={()=>{selected=undefined;error="";}}>Cancel</button>
        <button class="btn danger" disabled={busy} onclick={()=>remove(space)}>{busy ? "Deleting…" : "Delete permanently"}</button>
      </div>
    {:else if busy}
      <p role="status">Loading workspaces…</p>
    {:else if !error}
      {#each spaces as space (space.id)}
        <div class="row" {@attach feedback("WorkspaceRow", () => ({ slug: space.slug }))}>
          <div class="grow"><strong>{space.name}</strong><p class="hint">/{space.slug}</p></div>
          <button class="btn" aria-label={`Delete ${space.name} (/${space.slug})`} onclick={()=>selected=space}>Delete…</button>
        </div>
      {:else}
        <p>No workspaces.</p>
      {/each}
    {/if}
    {#if error}
      <p class="error" role="alert">{error}</p>
      {#if !selected}<button class="btn" disabled={busy} onclick={() => void load()}>Try again</button>{/if}
    {/if}
  </div>
</Modal>

<style>
  .stack { overflow-wrap: anywhere; }
  .btn.danger:hover:not(:disabled) { background: var(--danger); opacity: .9; }
</style>
