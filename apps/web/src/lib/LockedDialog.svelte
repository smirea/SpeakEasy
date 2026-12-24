<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import Modal from "./Modal.svelte";
  import type { Room } from "./room.svelte.ts";

  let { locked }: { locked: NonNullable<Room["locked"]> } = $props();
</script>

<Modal title={locked.removes ? "Remove something booked?" : "Change something booked?"} close={()=>locked.answer(false)}>
  <div class="stack" {@attach feedback("ConfirmedChange", () => ({ notice: locked.notice }))}>
    <p>{locked.notice} {locked.removes ? "Removing it here won’t cancel the booking." : "Changing it here won’t change the booking."}</p>
    <div class="row">
      <!-- svelte-ignore a11y_autofocus -->
      <button class="btn" autofocus onclick={()=>locked.answer(false)}>Keep as it is</button>
      {#if locked.propose}<button class="btn" onclick={locked.propose}>Propose it</button>{/if}
      <button class="btn danger" onclick={()=>locked.answer(true)}>{locked.removes ? "Remove anyway" : "Change anyway"}</button>
    </div>
  </div>
</Modal>
