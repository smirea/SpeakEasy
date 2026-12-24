<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { fullDateTime } from "./api.ts";
  import { touchTip } from "./touchTip.ts";
  import type { Message } from "@repo/shared";
  import type { Dialog } from "./dialogs.ts";
  import type { Outgoing, Room } from "./room.svelte.ts";
  import AgentProgress from "./AgentProgress.svelte";
  import Avatar from "./Avatar.svelte";
  import MessageActions from "./MessageActions.svelte";
  import MessageBody from "./MessageBody.svelte";
  import MessageTime from "./MessageTime.svelte";
  import ProgressTimeline from "./ProgressTimeline.svelte";

  let {
    room,
    message: m,
    item,
    grouped: groupWithPrevious = false,
    open,
    onDraft,
    onEdit,
  }: {
    room: Room;
    message: Message;
    item?: Outgoing;
    grouped?: boolean;
    open: (dialog: Dialog, target?: string) => void;
    onDraft: (text: string) => void;
    onEdit: (message: Message) => void;
  } = $props();

  const grouped = $derived(groupWithPrevious && !m.edited);
  const author = $derived(room.member(m.author));
  const external = $derived(m.origin === "email" || m.origin === "webhook");
  let actions = $state<MessageActions>();
  let picked = $state<string>();
  let pickerFrom = $state<"reactions" | "actions">();
</script>

<div
  class="reply-row"
  class:grouped
  class:pending={item && !item.error}
  role="listitem"
  id={"m" + m.seq}
  {@attach feedback(undefined, () => ({ grouped, edited: !!m.edited, pending: !!item && !item.error }))}
>
  {#if !grouped}
    <div class="reply-meta">
      <button class="reply-avatar" onclick={() => open("member", m.author)} aria-label={author.name}>
        <Avatar {room} member={author} size={20}/>
      </button>
      <button class="name truncate" class:agent-name={author.kind === "agent"} onclick={() => open("member", m.author)}>
        {author.name}
      </button>
      {#if m.origin !== "human"}<span class="origin" class:external>{m.origin}</span>{/if}
      {#if m.progress}
        <ProgressTimeline
          progress={m.progress}
          at={m.at}
          completed
          timeFormat={room.timeFormat}
          linkUrl={item ? "" : room.messageUrl(m)}
          onCopyError={() => room.toast("Couldn’t access your clipboard.")}
        />
      {:else}
        <MessageTime {room} message={m}/>
      {/if}
      {#if m.edited}<span class="edited" title={fullDateTime(m.edited, room.timeFormat)} {@attach touchTip}>edited{m.editor ? ` by ${room.member(m.editor).name}` : ""}</span>{/if}
    </div>
  {/if}
  <MessageBody
    {room}
    message={m}
    {item}
    compact
    bind:picked
    pickerOpen={pickerFrom === "reactions"}
    {onDraft}
    onReact={emoji => actions?.react(emoji)}
    onOpenPicker={anchor => actions?.openPicker(anchor, "reactions")}
  />
  {#each room.progress.get(m.seq) ?? [] as progress (progress.agent)}
    <AgentProgress {room} {progress} {open}/>
  {/each}
  {#if !item}
    <MessageActions bind:this={actions} {room} message={m} compact bind:picked bind:pickerFrom {open} edit={onEdit}/>
  {/if}
</div>

<style>
  .reply-row {
    --reply-end:6px; position:relative; padding:5px var(--reply-end) 5px 4px; margin-left:-4px; margin-top:2px; border-radius:8px;
    transition:background-color 110ms,opacity 135ms;
  }
  .reply-row:first-child { margin-top:0; }
  .reply-row.grouped { margin-top:0; padding-top:1px; padding-bottom:2px; }
  .reply-row.pending { opacity:.62; }
  .reply-row:hover, .reply-row:focus-within { background:color-mix(in srgb,var(--soft) 55%,transparent); }
  .reply-row:hover > :global(.message-actions), .reply-row:focus-within > :global(.message-actions) { opacity:1; pointer-events:auto; translate:0; }
  .reply-meta { display:flex; align-items:center; gap:6px; margin-bottom:2px; min-width:0; }
  .reply-avatar { display:flex; flex:none; }
  .name { font-weight:630; letter-spacing:-.012em; font-size:13.5px; }
  .name:hover { text-decoration:underline; }
  .origin { font-size:10px; line-height:15px; color:var(--accent); background:var(--accent-soft); border-radius:5px; padding:0 5px; font-weight:580; text-transform:capitalize; }
  .origin.external { color:var(--warn); background:var(--warning-bg); }
  .edited { font-size:11px; display:inline-flex; color:var(--muted); align-items:center; gap:4px; }
  @media (hover:none) {
    .reply-meta { padding-right:30px; }
    .reply-row.grouped { --reply-end:32px; }
  }
</style>
