<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { finishGesture } from "@whimsical-icons/lucide-svelte/runtime";
  import { Copy, Ellipsis, MessageSquarePlus, Pencil, Reply, Share, SmilePlus, Trash2 } from "@whimsical-icons/lucide-svelte";
  import { canDeleteMessage, type Message } from "@repo/shared";
  import { useActive, whenActive } from "./activity.svelte.ts";
  import { popover } from "./popover.ts";
  import type { Dialog } from "./dialogs.ts";
  import type { Room } from "./room.svelte.ts";
  import EmojiPicker from "./EmojiPicker.svelte";
  import Modal from "./Modal.svelte";
  import RichText from "./RichText.svelte";

  let {
    room,
    message: m,
    compact = false,
    threadCount = 0,
    threadOpen = false,
    picked = $bindable(),
    pickerFrom = $bindable(),
    open,
    edit,
    reply,
    toggleThread,
  }: {
    room: Room;
    message: Message;
    compact?: boolean;
    threadCount?: number;
    threadOpen?: boolean;
    picked?: string;
    pickerFrom?: "reactions" | "actions";
    open: (dialog: Dialog, id?: string) => void;
    edit: (message: Message) => void;
    reply?: (message: Message) => void;
    toggleThread?: (seq: number, options?: { focus?: boolean; scroll?: "composer" | "panel" }) => void;
  } = $props();

  const own = $derived(m.author === room.user);
  const external = $derived(m.origin === "email" || m.origin === "webhook");
  const canEdit = $derived(!m.deleted && own && !external);
  const canDelete = $derived(!m.deleted && canDeleteMessage(m, room.me, room.role()));
  const canChannelActions = $derived(!compact && !room.channelById(m.channel)?.dm);

  const isActive = useActive();
  let more = $state(false);
  let deleting = $state(false);
  let busy = $state(false);
  let picker = $state.raw<{ anchor: DOMRect; from: "reactions" | "actions" }>();

  $effect(() => {
    if (!isActive()) {
      more = false;
      picker = undefined;
    }
    pickerFrom = picker?.from;
  });

  whenActive(
    document,
    "keydown",
    e => {
      if (!e.defaultPrevented && e.key === "Escape") {
        e.preventDefault();
        more = false;
      }
    },
    { when: () => more },
  );

  export function openPicker(anchor: DOMRect, from: "reactions" | "actions" = "reactions") {
    more = false;
    picker = { anchor, from };
  }

  export function react(emoji: string) {
    picked = picker && !m.reactions[emoji]?.includes(room.user) ? emoji : undefined;
    picker = undefined;
    room.call("reaction", { seq: m.seq, emoji }).catch(err => {
      if (picked === emoji) picked = undefined;
      room.report(err);
    });
  }

  async function remove() {
    deleting = false;
    busy = true;
    try {
      await room.call("messages", { seq: m.seq }, "DELETE");
    } catch (err) {
      room.report(err);
    } finally {
      busy = false;
    }
  }

  function copy() {
    more = false;
    navigator.clipboard
      .writeText(m.text)
      .then(() => room.toast("Message copied"))
      .catch(() => room.toast("Couldn’t access your clipboard."));
  }

  function copyLink() {
    more = false;
    const url = room.messageUrl(m);
    if (!url) return;
    navigator.clipboard
      .writeText(url)
      .then(() => room.toast("Message link copied"))
      .catch(() => room.toast("Couldn’t access your clipboard."));
  }
</script>

{#if more}<button class="away" aria-label={compact ? "Close reply menu" : "Close message menu"} onclick={() => (more = false)}></button>{/if}
<div
  class="message-actions"
  class:compact
  class:opened={more || !!picker}
  role="group"
  aria-label={compact ? "Reply actions" : "Message actions"}
  {@attach feedback(compact ? "ReplyActions" : "MessageActions", () => ({ menuOpen: more, emojiOpen: !!picker }))}
>
  <button
    class="icon bubble left"
    class:react-action={compact}
    aria-label="React"
    aria-haspopup="dialog"
    aria-expanded={picker?.from === "actions"}
    onclick={e => openPicker(e.currentTarget.getBoundingClientRect(), "actions")}
  ><SmilePlus size={compact ? 15 : 16}/></button>
  {#if canChannelActions}
    <button
      class="icon bubble left"
      aria-label={threadCount ? (threadOpen ? "Close thread" : "Open thread") : "Start thread"}
      aria-expanded={threadOpen}
      onclick={() => { more = false; toggleThread?.(m.seq, { focus: !threadOpen && threadCount === 0, scroll: "composer" }); }}
    ><MessageSquarePlus size={16}/></button>
    {#if reply}
      <button class="icon bubble left reply-action" aria-label="Reply" onclick={() => { more = false; reply(m); }}><Reply size={17}/></button>
    {/if}
  {/if}
  {#if compact || m.text || canDelete || canChannelActions}
    <button class="icon bubble left" aria-label={compact ? "Reply actions" : "Message actions"} aria-expanded={more} onclick={() => (more = !more)}>
      <Ellipsis size={compact ? 16 : 18}/>
    </button>
  {/if}
  {#if more}
    <div {@attach popover} out:finishGesture class="popover options" {@attach feedback(compact ? "ThreadReplyMenu" : "MessageMenu", () => ({ canEdit, canDelete }))}>
      {#if compact}
        <button class="menu-item touch-react" onclick={e => openPicker(e.currentTarget.getBoundingClientRect(), "actions")}>
          <SmilePlus size={15}/>Add reaction
        </button>
      {:else if canChannelActions && reply}
        <button class="menu-item touch-reply" onclick={() => { more = false; reply(m); }}><Reply size={15}/>Reply in channel</button>
      {/if}
      {#if m.text}<button class="menu-item" onclick={copy}><Copy size={15}/>Copy text</button>{/if}
      {#if m.seq > 0}<button class="menu-item" onclick={copyLink}><Share size={15}/>Copy link</button>{/if}
      {#if canEdit}<button class="menu-item" onclick={() => { more = false; edit(m); }}><Pencil size={15}/>Edit</button>{/if}
      {#if canDelete}
        <button class="menu-item danger" disabled={busy} onclick={() => { more = false; deleting = true; }}><Trash2 size={15}/>Delete</button>
      {/if}
    </div>
  {/if}
</div>

{#if picker}
  <EmojiPicker {room} anchor={picker.anchor} pick={react} add={() => { picker = undefined; open("emoji"); }} close={() => (picker = undefined)}/>
{/if}
{#if deleting && canDelete}
  <Modal title={compact ? "Delete reply?" : "Delete message?"} close={() => (deleting = false)}>
    <div class="stack">
      <div class="preview"><RichText text={m.text || m.card?.title || m.files[0]?.name || ""} {room} inline/></div>
      <div class="row">
        <div class="grow"></div>
        <button class="btn" onclick={() => (deleting = false)}>Cancel</button>
        <button class="btn danger" onclick={remove} disabled={busy}>Delete</button>
      </div>
    </div>
  </Modal>
{/if}

<style>
  .message-actions {
    position:absolute; display:flex; top:-14px; right:20px; padding:2px;
    border:1px solid var(--line); border-radius:10px; background:var(--surface);
    box-shadow:0 2px 7px #122b200c; opacity:0; pointer-events:none; z-index:1;
  }
  .message-actions.compact { top:-10px; right:4px; border-radius:9px; box-shadow:0 2px 6px #122b200c; }
  .message-actions .icon { position:static; width:29px; height:28px; }
  .message-actions.compact .icon { width:26px; height:25px; }
  .message-actions.opened { opacity:1; pointer-events:auto; z-index:15; }
  .away { position:fixed; inset:0; cursor:default; z-index:12; }
  .options { top:calc(100% + 3px); right:0; width:154px; }
  .compact .options { width:146px; }
  .options:popover-open { right:calc(anchor(right) + 1px); top:calc(anchor(bottom) + 2px); position-try-fallbacks:flip-block; }
  .touch-reply, .touch-react { display:none; }
  .preview { padding:10px; border-radius:8px; border:1px solid var(--line); color:var(--dim); max-height:130px; overflow:auto; white-space:pre-wrap; overflow-wrap:anywhere; }
  @media (max-width:760px) { .message-actions:not(.compact) { right:10px; } }
  @media (hover:hover) and (prefers-reduced-motion:no-preference) {
    .message-actions { translate:0 3px; transition:opacity 100ms,translate 135ms var(--ease-out-fast); }
    .message-actions.compact { translate:0 2px; transition:opacity 100ms,translate 130ms var(--ease-out-fast); }
    .message-actions.opened { translate:0; }
  }
  @media (hover:none) {
    .message-actions { opacity:1; pointer-events:auto; top:0; right:8px; box-shadow:none; border:0; padding:0; background:transparent; }
    .message-actions.compact { top:2px; right:2px; }
    .message-actions .icon { opacity:.7; width:28px; }
    .message-actions.compact .icon { opacity:.65; width:26px; }
    .reply-action, .react-action { display:none; }
    .touch-reply, .touch-react { display:flex; }
  }
</style>
