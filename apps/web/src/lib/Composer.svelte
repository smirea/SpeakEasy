<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { popover } from "./popover.ts";
  import { MediaQuery } from "svelte/reactivity";
  import { flushSync, untrack } from "svelte";
  import {
    ArrowUp,
    Check,
    File as FileIcon,
    Headphones,
    MessageSquarePlus,
    Paperclip,
    Pencil,
    Plus,
    Reply,
    Smile,
    X,
  } from "@whimsical-icons/lucide-svelte";
  import { channelName, excerpt, maxText, maxFile, type Message, type Member, type Quote } from "@repo/shared";
  import { cached, remember, size } from "./api.ts";
  import { celebrate, finishGesture } from "@whimsical-icons/lucide-svelte/runtime";
  import Avatar from "./Avatar.svelte";
  import MessageInput from "./MessageInput.svelte";
  import RichText from "./RichText.svelte";
  import EmojiPicker from "./EmojiPicker.svelte";
  import type { Room } from "./room.svelte.ts";

  let { room, open, sent }: { room: Room; open: (dialog: string, target?: string) => void; sent: () => void } = $props();
  const key = untrack(() => `draft:${room.user}:${room.space.id}:${room.channelId}`);
  const saved = untrack(() => cached<string | { text: string; reply: Quote }>(key) ?? "");
  let text = $state(typeof saved === "string" ? saved : saved.text);
  let sendButton = $state<HTMLButtonElement>()!;
  let input = $state<MessageInput>()!;
  const mobile = new MediaQuery("(max-width: 760px)");
  let expanded = $state(false);
  const collapsed = $derived(mobile.current && !expanded);
  let box = $state<HTMLDivElement>();

  $effect(() => {
    if (!mobile.current) more = false;
  });

  function expand() {
    // Keep focus in the tap gesture for iOS. Reveal the caret as the glass finishes expanding.
    flushSync(() => expanded = true);
  }

  export function collapse() {
    if (mobile.current && !picker && !box?.matches(":focus-within")) {
      more = false;
      expanded = false;
    }
  }

  let picker = $state.raw<DOMRect>();
  let target = $state.raw<Quote | undefined>(typeof saved === "string" ? undefined : saved.reply);
  let editing = $state.raw<Message>();
  // Prefer the current message, keeping the excerpt for replies older than the cached timeline.
  const parent = $derived(target && room.timeline.find(m => m.seq === target?.seq));
  const reply = $derived(editing || parent?.deleted || target?.deleted ? undefined : parent ? excerpt(parent) : target);
  let original = $state("");
  let files = $state.raw<File[]>([]);
  let fileInput = $state<HTMLInputElement>()!;
  let moreButton = $state<HTMLButtonElement>();
  let tools = $state<HTMLDivElement>();
  let more = $state(false);
  let attachButton = $state<HTMLButtonElement>();
  let saving = $state(false);
  let cursor = $state(0);
  const listId = $props.id();
  let mentionIndex = $state(0);
  let dismissed = $state(false);
  const query = $derived(
    text
      .slice(0, cursor)
      .match(/(?:^|\s)@([\w-]*)$/)?.[1]
      .toLowerCase(),
  );
  const choices = $derived(
    collapsed || query === undefined || dismissed
      ? []
      : room.members.filter(m => m.handle.includes(query!) || m.name.toLowerCase().includes(query!) || m.aliases?.includes(query!))
        .sort((a,b) => Number(b.handle.startsWith(query!)) - Number(a.handle.startsWith(query!))).slice(0, 7),
  );
  const canSend = $derived(
    !!(text.trim() || files.length || editing?.files.length || editing?.card) && !saving && text.length <= maxText,
  );
  const statuses = $derived(Object.entries(room.presence.activity[room.channelId] ?? {}));
  const waiting = $derived(
    room.state.integrations.filter(
      i => i.waiting?.includes(room.channelId) && !room.presence.activity[room.channelId]?.[i.agent]
        && !room.state.progress?.some(p => p.agent === i.agent && p.channel === room.channelId),
    ),
  );

  $effect(() => {
    if (!editing) remember(key, reply ? { text, reply } : text || null);
  });
  $effect(() => {
    if (editing && room.timeline.some(m => m.seq === editing?.seq && m.deleted)) {
      text = original;
      editing = undefined;
    }
  });
  function changed(position: number, dismiss: boolean) {
    cursor = position;
    dismissed = dismiss;
    mentionIndex = 0;
  }
  function focus(position?: number) {
    expand();
    cursor = position ?? text.length;
    input?.focus(cursor);
  }
  function resetTarget() {
    if (editing) text = original;
    else target = undefined;
    editing = undefined;
    dismissed = true;
    focus();
  }
  export function draft(value: string, message?: Message) {
    if (editing) resetTarget();
    if (message) target = excerpt(message);
    if (value) text = text ? text + "\n" + value : value;
    dismissed = true;
    focus();
  }
  export function edit(message: Message) {
    if (!editing) original = text;
    editing = message;
    text = message.text;
    dismissed = true;
    focus();
  }
  export function insert(value: string) {
    expand();
    input?.insert(value);
    picker = undefined;
  }
  function choose(member: Member) {
    input.finishComposition();
    if (query === undefined) return;
    const start = cursor - query.length - 1;
    const tag = "@" + member.handle + " ";
    input.insert(tag, { start, end: cursor });
    dismissed = true;
  }
  export function attach(items: File[]) {
    if (editing) {
      room.toast("Finish editing before adding files.");
      return;
    }
    if (files.length + items.length > 10 || items.some(f => f.size > maxFile || !f.size)) {
      room.toast("Choose up to 10 nonempty files of 20 MB or less.");
      return;
    }
    files = [...files, ...items];
    // The native picker can cover the initial snap. Catch drops and pastes too.
    const button = moreButton ?? attachButton;
    if (items.length && button) celebrate(button);
    focus();
  }
  async function submit() {
    more = false;
    input.finishComposition();
    if (!canSend) return;
    if (editing) {
      saving = true;
      try {
        await room.call("messages", { seq: editing.seq, text: text.trim() }, "PATCH");
        resetTarget();
      } catch (err) {
        room.report(err);
      } finally {
        saving = false;
      }
      return;
    }
    room.send(text.trim(), files, reply);
    text = "";
    cursor = 0;
    target = undefined;
    files = [];
    picker = undefined;
    sent();
    focus();
  }
  function keydown(e: KeyboardEvent) {
    if (choices.length) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        mentionIndex = (mentionIndex + (e.key === "ArrowDown" ? 1 : -1) + choices.length) % choices.length;
        e.preventDefault();
        return;
      }
      if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) {
        e.preventDefault();
        choose(choices[mentionIndex] ?? choices[0]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        dismissed = true;
        return;
      }
    }
    if (e.key === "Escape" && (editing || reply)) {
      e.preventDefault();
      resetTarget();
    }
    if (e.key === "Enter" && !e.shiftKey && (!matchMedia("(pointer:coarse)").matches || e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      if (canSend) celebrate(sendButton);
      void submit();
    }
    if (e.key === "ArrowUp" && !text && !files.length && !reply) {
      const last = room.timeline.findLast(m => m.author === room.user && !m.deleted && m.origin === "human");
      if (last) {
        e.preventDefault();
        edit(last);
      }
    }
  }
</script>

<svelte:window
  onpointerdown={e=>{if (more && !tools?.contains(e.target as Node)) more=false;}}
  onkeydowncapture={e=>{
    if (more && e.key==="Escape") {
      e.preventDefault();
      e.stopPropagation();
      more = false;
      if (tools?.matches(":focus-within")) moreButton?.focus();
    }
  }}/>
<div class="bottom">
  {#each statuses as [id,activity]}
    <div class="activity" {@attach feedback("AgentActivity", () => ({ waiting: false }))}>
      <i aria-hidden="true"></i><b class="agent-name">{room.member(id).name}</b><span class="truncate"><RichText {room} text={activity} inline/></span>
    </div>
  {/each}
  {#if room.connected && !room.channel?.stopped}
    {#each waiting as info}
      {@const reason=room.agentStatus(info.agent).reason}
      {#if reason}
        <div class="activity" {@attach feedback("AgentActivity", () => ({ waiting: true, paused: !!info.paused }))}>
          <button class="link truncate" onclick={()=>open("member",info.agent)}><span class="agent-name">{room.member(info.agent).name}</span></button>
          <span>{reason}.</span>
          {#if info.paused}
            <button class="link" onclick={()=>room.call("pause",{agent:info.agent,paused:false}).catch(room.report)}>Resume</button>
          {/if}
        </div>
      {/if}
    {/each}
  {/if}
  {#if room.channel?.stopped}
    <div class="stopped" {@attach feedback("AgentsPaused", () => ({ canResume: !!room.channel?.dm }))}>
      Agents paused after consecutive replies.
      {#if room.channel?.dm}
        <button class="link" onclick={()=>room.call("continue",{channel:room.channelId}).catch(room.report)}>Let them continue</button>
      {:else}Send a message to continue.{/if}
    </div>
  {/if}
  {#if room.channel?.dm}
    <div class="public" {@attach feedback("Composer", () => ({ readOnly: true }))}>Only <span class="agent-name">{channelName(room.channel,room.members)}</span> can post here. Everyone can read along.</div>
  {:else}
    <div class="dock" class:collapsed>
      {#if collapsed}
        <button class="compose" {@attach feedback("ComposeButton")} aria-label={text || reply || files.length || editing ? "Resume draft" : "Compose message"}
          onclick={() => focus()}>
          <MessageSquarePlus size={24}/>
        </button>
      {/if}
      <div class="editor" {@attach feedback("Composer", () => ({ editing: !!editing, replying: !!reply, readOnly: false }))}>
        <div class="box" bind:this={box} inert={collapsed} onfocusin={()=>expanded=true} {@attach feedback("ComposeBox", () => ({ files: editing ? 0 : files.length, canSend, saving }))}>
          {#if choices.length}
            <div {@attach popover} class="popover choices" id={listId} role="listbox" aria-label="Mention suggestions"
              {@attach feedback("MentionSuggestions", () => ({ count: choices.length }))}>
              <!-- Feedback merges the options into the listbox unless each row has its own tag. -->
              {#each choices as member,i}
                <button class="menu-item" class:active={i===mentionIndex} role="option" id={`${listId}-${i}`}
                  {@attach feedback("MentionSuggestion", () => ({ agent: member.kind === "agent", selected: i === mentionIndex }))}
                  aria-selected={i===mentionIndex} tabindex="-1" onmousedown={e=>e.preventDefault()} onclick={()=>choose(member)}>
                  <Avatar {room} {member} size={25}/><b class="truncate" class:agent-name={member.kind==="agent"}>{member.name}</b>
                  {#if member.kind==="agent"}<small class="muted truncate">{room.agentStatus(member.id).label}</small>{/if}
                </button>
              {/each}
            </div>
          {/if}
          {#if reply || editing}
            {@const item = reply ?? excerpt(editing!)}
            {@const author = room.member(item.author)}
            <div class="target row" {@attach feedback("MessageTarget", () => ({ replying: !!reply, editing: !!editing }))}>
              {#if reply}<Reply size={16}/>{:else}<Pencil size={15}/>{/if}
              <span class="grow truncate"><b>{#if reply}Replying to <span class:agent-name={author.kind==="agent"}>{author.name}</span>{:else}Editing message{/if}</b>
                <span class="muted"><RichText {room} text={item.text} inline/></span></span>
              <button class="icon tiny bubble end" aria-label={reply ? "Cancel reply" : "Cancel edit"} onclick={resetTarget}><X size={15}/></button>
            </div>
          {/if}
          {#if files.length && !editing}
            <div class="files">
              {#each files as file,i}
                <span class="file row" {@attach feedback("DraftAttachment", () => ({ position: i + 1 }))}>
                  <FileIcon size={17}/><span class="truncate">{file.name}</span>
                  <small>{size(file.size)}</small>
                  <button class="icon tiny bubble left" aria-label={`Remove file ${i+1} of ${files.length}`} onclick={()=>files=files.filter((_,j)=>j!==i)}><X size={14}/></button>
                </span>
              {/each}
            </div>
          {/if}
          <div class="entry">
            <MessageInput bind:this={input} bind:text {room} {keydown} {changed} {attach}
              listId={choices.length ? listId : undefined} activeIndex={mentionIndex}/>
            <div class="tools" bind:this={tools} role="group" aria-label="Message tools"
              {@attach feedback("ComposerTools", () => ({ editing: !!editing, emojiOpen: !!picker, canSend }))}>
              <input type="file" multiple hidden aria-label="Attach files" bind:this={fileInput} onchange={e=>{attach([...e.currentTarget.files??[]]);e.currentTarget.value="";}}/>
              {#if mobile.current}
                <button bind:this={moreButton} class="icon more" aria-label="More message tools" aria-expanded={more}
                  onmousedown={e=>e.preventDefault()} onclick={()=>{more=!more;dismissed=true;}}>
                  {#if more}<X size={20}/>{:else}<Plus size={20}/>{/if}
                </button>
              {/if}
              <div class="extras" class:shown={more}>
                {#if !editing}<button bind:this={attachButton} class="icon bubble" aria-label="Attach files" onclick={()=>{more=false;fileInput.click();}}><Paperclip size={18}/></button>{/if}
                {#if !room.presence.huddles[room.channelId] && room.voice.channel!==room.channelId}
                  <button class="icon bubble huddle" out:finishGesture aria-label="Start huddle" aria-describedby="huddle-saving"
                    disabled={!room.connected || !!room.voice.channel} onclick={()=>{more=false;room.voice.join(room.channelId);}}>
                    <Headphones size={18}/>
                    <span hidden id="huddle-saving">Audio saves to this channel by default</span>
                  </button>
                {/if}
                <button class="icon bubble end" aria-label="Insert emoji" aria-haspopup="dialog" aria-expanded={!!picker} onclick={e=>{picker=e.currentTarget.getBoundingClientRect();more=false;}}><Smile size={18}/></button>
              </div>
              {#if text.length>maxText-300}<span class="hint">{maxText-text.length}</span>{/if}
              {#if editing}<button class="cancel" onclick={resetTarget}>Cancel</button>{/if}
              <button bind:this={sendButton} class="send bubble end" aria-label={editing?"Save edit":"Send message"} disabled={!canSend} onclick={submit}>
                {#if editing}<Check size={18}/>{:else}<ArrowUp size={20} strokeWidth={2.4}/>{/if}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  {/if}
</div>
{#if picker}
  <EmojiPicker {room} anchor={picker} pick={insert} close={()=>picker=undefined} add={()=>{picker=undefined;open("emoji");}}/>
{/if}

<style>
  .bottom { margin:7px 23px max(21px,var(--safe-bottom,env(safe-area-inset-bottom))); }
  .activity { display:flex; gap:6px; color:var(--muted); font-size:12px; padding:4px 8px; align-items:center; background:var(--surface); border-radius:9px; margin-bottom:6px; }
  .activity i { background:var(--accent); width:6px; height:6px; border-radius:50%; animation:pulse 1.5s infinite; }
  @keyframes pulse { 50% {opacity:.2;} }
  .stopped,.public { padding:12px; border-radius:9px; text-align:center; font-size:12px; margin-bottom:6px; }
  .stopped { color:var(--warn); background:var(--warning-bg); }
  .public { background:var(--soft); color:var(--muted); }
  .box { position:relative; padding:7px 8px; border:1px solid var(--edge); border-radius:15px; background:var(--surface); box-shadow:var(--shadow); transition:box-shadow 140ms,border-color 140ms; }
  .box:focus-within { border-color:color-mix(in srgb,var(--accent) 58%,var(--line)); box-shadow:0 0 0 3px color-mix(in srgb,var(--accent) 6%,transparent),var(--shadow); }
  .entry { display:flex; align-items:flex-end; gap:4px; }
  .tools { display:flex; align-items:center; flex:none; gap:2px; }
  .extras { display:contents; }
  .tools .icon { color:var(--muted); }
  .huddle::after { content:attr(aria-label) " · Audio saves to this channel by default"; width:190px; right:-52px; left:auto; translate:0; transform-origin:70% bottom; }
  .send { width:32px; height:32px; border-radius:9px; display:grid; place-items:center; color:var(--accent-ink); background:var(--accent); }
  .send:hover { background:var(--accent-strong); }
  .send:disabled { color:var(--muted); background:var(--soft); opacity:1; }
  /* Clearing the draft disables the button before the outgoing arrow has left. */
  .send:disabled:has(:global([data-launch="1"])) { color:var(--accent-ink); background:var(--accent); }
  @media(prefers-reduced-motion:no-preference) {
    .target,.file { animation:reveal 140ms var(--ease-out-fast); }
  }
  .cancel { color:var(--muted); font-size:12px; margin-right:12px; }
  .choices { bottom:calc(100% + 5px); left:0; max-height:37dvh; overflow:auto; width:min(325px,100%); }
  .choices:popover-open { bottom:calc(anchor(top) + 4px); left:calc(anchor(left) + 1px); width:min(325px,anchor-size(width) - 2px); }
  .target { padding:6px 8px; margin:0 1px 11px; background:var(--soft); color:var(--accent); font-size:12px; border-radius:8px; }
  .target b { margin-right:8px; }
  .files { display:flex; flex-wrap:wrap; gap:6px; max-height:114px; overflow:auto; margin-bottom:10px; }
  .file { border:1px solid var(--line); border-radius:8px; gap:7px; padding:4px 5px 4px 8px; font-size:12px; max-width:min(240px,100%); }
  .file .bubble::after { content:"Remove"; }
  .file small { white-space:nowrap; color:var(--muted); }
  @media(max-width:760px) {
    .bottom { margin:5px 11px max(11px,var(--safe-bottom,env(safe-area-inset-bottom))); }
    .bottom:has(.dock:not(.collapsed)) { margin-inline:env(safe-area-inset-left) env(safe-area-inset-right); }
    .entry { position:relative; display:block; padding-bottom:40px; }
    /* Keep the scrollable text above the controls, even on the last line. */
    .tools { position:absolute; bottom:0; right:3px; gap:6px; }
    .tools .bubble::after { display:none; }
    .files { flex-wrap:nowrap; margin-bottom:2px; }
    .file { flex:none; }
    /* Leave room for the composer and bottom inset above the keyboard. */
    .choices:popover-open {
      max-height:min(37dvh,max(56px,var(--visible-height,100dvh) - anchor-size(height) - max(11px,var(--safe-bottom,env(safe-area-inset-bottom))) - 8px));
    }
    .extras,.cancel { display:none; }
    .extras.shown { display:flex; order:-1; gap:4px; border-radius:20px; background:var(--soft); }
    .more,.send { width:38px; height:38px; border-radius:50%; }
    .more { background:var(--soft); }
    .hint { order:-2; }
    .target { margin-bottom:2px; }
    @media(prefers-reduced-motion:no-preference) {
      .extras.shown { animation:reveal 140ms var(--ease-out-fast); }
    }
    .bottom:has(.collapsed) { pointer-events:none; }
    .bottom > :not(.dock), .compose { pointer-events:auto; }
    .dock { position:relative; min-height:50px; }
    .dock::before {
      content:""; position:absolute; inset:0; border:1px solid transparent; border-radius:15px;
      background:var(--surface); box-shadow:var(--shadow); backdrop-filter:blur(18px) saturate(160%);
      transition:left 180ms var(--ease-out-fast),border-radius 180ms,background 180ms;
    }
    .collapsed::before {
      left:calc(100% - 50px); border-radius:50px; border-color:color-mix(in srgb,var(--accent) 38%,var(--line));
      background:linear-gradient(145deg,#ffffff21,transparent),color-mix(in srgb,var(--surface) 70%,transparent);
      box-shadow:inset 0 1px 0 #ffffff38,0 3px 14px #0002;
    }
    .compose {
      position:absolute; inset:0 0 auto auto; display:grid; place-items:center; width:50px; height:50px;
      color:var(--accent); border-radius:50%; transition:scale 120ms var(--ease-settle);
    }
    @media(prefers-reduced-motion:no-preference) { .compose:active { scale:.92; } }
    .box { min-height:50px; padding:5px; background:transparent; box-shadow:none; }
    .editor { transition:opacity 85ms 95ms; }
    /* A second tap on the bubble must not send a restored draft mid-morph. */
    .tools { transition:visibility 0s 180ms; }
    .collapsed .tools { visibility:hidden; transition-delay:0ms; }
    .collapsed .editor { position:absolute; inset:auto 0 0; opacity:0; pointer-events:none; transition-delay:0ms; }
    .send { margin-right:2px; }
  }
</style>
