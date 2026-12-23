<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";

  let { name = $bindable(), description = $bindable() }: { name: string; description: string } = $props();

  // One character for one, so the cursor stays where it is. The server drops anything else a link can't carry.
  function dash(field: HTMLInputElement) {
    if (/\s/.test(field.value)) {
      const at = field.selectionStart;
      field.value = field.value.replace(/\s/g, "-");
      field.setSelectionRange(at, at);
    }
    name = field.value;
  }
</script>

<div class="stack" {@attach feedback("ChannelFields")}>
  <label class="label">Channel name<input class="field" required value={name} maxlength="48" placeholder="dinner-plans"
    autocapitalize="none" oninput={e=>dash(e.currentTarget)}/></label>
  <label class="label">Description (optional)<input class="field" bind:value={description} maxlength="200" placeholder="What’s this channel for?"/></label>
</div>
