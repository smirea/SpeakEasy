<script lang="ts">
  import { tick, untrack } from "svelte";
  import { AtSign, ArrowUp, Check, File as FileIcon, Paperclip, Pencil, Reply, Smile, X } from "@lucide/svelte";
  import { channelName, maxText, maxFile, type Message, type Member } from "@repo/shared";
  import { cached, remember, size } from "./api.ts";
  import Avatar from "./Avatar.svelte";
  import Mention from "./Mention.svelte";
  import { mentionedMembers } from "./markdown.ts";
  import RichText from "./RichText.svelte";
  import EmojiPicker from "./EmojiPicker.svelte";
  import type { Room } from "./room.svelte.ts";

  let { room, open, sent }: { room: Room; open: (dialog: string, target?: string) => void; sent: () => void } = $props();
  const key = untrack(() => `draft:${room.user}:${room.space.id}:${room.channelId}`);
  let text = $state(untrack(() => cached<string>(key) ?? ""));
  let input = $state<HTMLTextAreaElement>()!;
  let picker = $state.raw<DOMRect>();
  let reply = $state.raw<Message>();
  let editing = $state.raw<Message>();
  let original = $state("");
  let files = $state.raw<File[]>([]);
  let fileInput = $state<HTMLInputElement>()!;
  let saving = $state(false);
  let cursor = $state(0);
  let mentionIndex = $state(0);
  let dismissed = $state(false);
  const query = $derived(
    text
      .slice(0, cursor)
      .match(/(?:^|\s)@([\w-]*)$/)?.[1]
      .toLowerCase(),
  );
  const choices = $derived(
    query === undefined || dismissed
      ? []
      : room.members.filter(m => m.handle.includes(query!) || m.name.toLowerCase().includes(query!)).slice(0, 7),
  );
  const mentions = $derived(mentionedMembers(text, room.members));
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
    if (!editing) remember(key, text || null);
    if (text !== undefined && input) {
      input.style.height = "auto";
      input.style.height = input.scrollHeight + "px";
    }
  });
  function focus(position?: number) {
    tick().then(() => {
      if (!input) return;
      input.focus();
      const at = position ?? input.value.length;
      input.setSelectionRange(at, at);
      cursor = at;
    });
  }
  function resetTarget() {
    if (editing) text = original;
    reply = undefined;
    editing = undefined;
    dismissed = true;
    focus();
  }
  export function draft(value: string, message?: Message) {
    if (editing) resetTarget();
    if (message) reply = message;
    if (value) text = text ? text + "\n" + value : value;
    dismissed = true;
    focus();
  }
  export function edit(message: Message) {
    if (!editing) original = text;
    editing = message;
    reply = undefined;
    text = message.text;
    dismissed = true;
    focus();
  }
  export function insert(value: string) {
    const start = input?.selectionStart ?? text.length;
    const end = input?.selectionEnd ?? text.length;
    text = text.slice(0, start) + value + text.slice(end);
    dismissed = false;
    picker = undefined;
    mentionIndex = 0;
    focus(start + value.length);
  }
  function choose(member: Member) {
    const start = cursor - (query?.length ?? 0) - 1;
    const tag = "@" + member.handle + " ";
    text = text.slice(0, start) + tag + text.slice(cursor);
    dismissed = true;
    focus(start + tag.length);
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
    focus();
  }
  async function submit() {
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
    reply = undefined;
    files = [];
    picker = undefined;
    sent();
    focus();
  }
  function keydown(e: KeyboardEvent) {
    if (e.isComposing) return;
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

<div class="bottom">
  {#each statuses as [id,activity]}
    <div class="activity"><i></i><b class="agent-name">{room.member(id).name}</b><span class="truncate">{activity}</span></div>
  {/each}
  {#if room.connected && !room.channel.stopped}
    {#each waiting as info}
      {@const reason=room.agentStatus(info.agent).reason}
      {#if reason}
        <div class="activity">
          <button class="link truncate" onclick={()=>open("member",info.agent)}><span class="agent-name">{room.member(info.agent).name}</span></button>
          <span>{reason}.</span>
          {#if info.paused}
            <button class="link" onclick={()=>room.call("pause",{agent:info.agent,paused:false}).catch(room.report)}>Resume</button>
          {/if}
        </div>
      {/if}
    {/each}
  {/if}
  {#if room.channel.stopped}
    <div class="stopped">
      Agents paused after consecutive replies.
      {#if room.channel.dm}
        <button class="link" onclick={()=>room.call("continue",{channel:room.channelId}).catch(room.report)}>Let them continue</button>
      {:else}Send a message to continue.{/if}
    </div>
  {/if}
  {#if room.channel.dm}
    <div class="public">Only <span class="agent-name">{channelName(room.channel,room.members)}</span> can post here. Everyone can read along.</div>
  {:else}
    <div class="box">
      {#if choices.length}
        <div class="popover choices">
          {#each choices as member,i}
            <button class="menu-item" class:active={i===mentionIndex} onmousedown={e=>e.preventDefault()} onclick={()=>choose(member)}>
              <Avatar {room} {member} size={25}/><b class="truncate" class:agent-name={member.kind==="agent"}>{member.name}</b>
              {#if member.kind==="agent"}<small class="muted truncate">{room.agentStatus(member.id).label}</small>{/if}
            </button>
          {/each}
        </div>
      {/if}
      {#if reply || editing}
        {@const item = reply ?? editing!}
        {@const author = room.member(item.author)}
        <div class="target row">
          {#if reply}<Reply size={16}/>{:else}<Pencil size={15}/>{/if}
          <span class="grow truncate"><b>{#if reply}Replying to <span class:agent-name={author.kind==="agent"}>{author.name}</span>{:else}Editing message{/if}</b>
            <span class="muted"><RichText {room} text={item.text||item.card?.title||item.files[0]?.name||""} inline/></span></span>
          <button class="icon tiny" aria-label="Cancel" onclick={resetTarget}><X size={15}/></button>
        </div>
      {/if}
      {#if files.length && !editing}
        <div class="files">
          {#each files as file,i}
            <span class="file row"><FileIcon size={17}/><span class="truncate">{file.name}</span>
              <small>{size(file.size)}</small>
              <button class="icon tiny" aria-label="Remove file" onclick={()=>files=files.filter((_,j)=>j!==i)}><X size={14}/></button>
            </span>
          {/each}
        </div>
      {/if}
      <textarea bind:this={input} bind:value={text} rows="1" maxlength={maxText} aria-label="Message"
        placeholder={`Message #${room.channel.name}`} onkeydown={keydown}
        oninput={e=>{ cursor=e.currentTarget.selectionStart; dismissed=false;mentionIndex=0; }}
        onclick={e=>{cursor=e.currentTarget.selectionStart;dismissed=false;}}
        onpaste={e=>{const pasted=e.clipboardData?.files;if(pasted?.length){ e.preventDefault();attach([...pasted]); }}}></textarea>
      <div class="tools">
        <input type="file" multiple hidden bind:this={fileInput} onchange={e=>{attach([...e.currentTarget.files??[]]);e.currentTarget.value="";}}/>
        {#if !editing}<button class="icon" aria-label="Attach files" title="Attach files" onclick={()=>fileInput.click()}><Paperclip size={18}/></button>{/if}
        <button class="icon" aria-label="Mention someone" title="Mention someone" onclick={()=>{
          const before=text.slice(0,input.selectionStart);
          insert(!before||/\s$/.test(before)?"@":" @");
        }}><AtSign size={18}/></button>
        <button class="icon" aria-label="Insert emoji" title="Insert emoji" onclick={e=>picker=e.currentTarget.getBoundingClientRect()}><Smile size={18}/></button>
        <div class="grow mentions">
          {#each mentions as member (member.id)}<Mention {room} {member}/>{/each}
        </div>
        {#if text.length>maxText-300}<span class="hint">{maxText-text.length}</span>{/if}
        {#if editing}<button class="cancel" onclick={resetTarget}>Cancel</button>{/if}
        <button class="send" aria-label={editing?"Save edit":"Send message"} title={editing?"Save edit":"Send message"} disabled={!canSend} onclick={submit}>
          {#if editing}<Check size={18}/>{:else}<ArrowUp size={20} strokeWidth={2.4}/>{/if}
        </button>
      </div>
    </div>
  {/if}
</div>
{#if picker}
  <EmojiPicker {room} anchor={picker} pick={insert} close={()=>picker=undefined} add={()=>{picker=undefined;open("emoji");}}/>
{/if}

<style>
  .bottom { padding:7px 23px max(21px,env(safe-area-inset-bottom)); background:var(--surface); flex:none; }
  .activity { display:flex; gap:6px; color:var(--muted); font-size:12px; padding:3px 2px 7px; align-items:center; }
  .activity i { background:var(--accent); width:6px; height:6px; border-radius:50%; animation:pulse 1.5s infinite; }
  @keyframes pulse { 50% {opacity:.2;} }
  .stopped,.public { padding:12px; border-radius:9px; text-align:center; font-size:12px; margin-bottom:6px; }
  .stopped { color:var(--warn); background:var(--warning-bg); }
  .public { background:var(--soft); color:var(--muted); }
  .box { position:relative; padding:12px 10px 9px; border:1px solid var(--edge); border-radius:15px; box-shadow:0 2px 6px #162e2208, 0 1px 2px #162e2205; transition:box-shadow 140ms,border-color 140ms; }
  .box:focus-within { border-color:color-mix(in srgb,var(--accent) 58%,var(--line)); box-shadow:0 0 0 3px color-mix(in srgb,var(--accent) 6%,transparent); }
  textarea { display:block; width:100%; resize:none; outline:0; padding:0 5px; max-height:min(210px,32dvh); font-size:14px; line-height:1.52; background:transparent; }
  .tools { display:flex; align-items:center; margin-top:12px; gap:2px; }
  .mentions { display:flex; gap:10px; overflow-x:auto; scrollbar-width:none; font-size:12px; margin-inline:4px; }
  .mentions :global(.mention) { flex:none; }
  .tools .icon { color:var(--muted); }
  .send { width:32px; height:32px; border-radius:9px; display:grid; place-items:center; color:var(--accent-ink); background:var(--accent); }
  .send:hover { background:var(--accent-strong); }
  .send:disabled { color:var(--muted); background:var(--soft); opacity:1; }
  @media(prefers-reduced-motion:no-preference) {
    .target,.file { animation:reveal 140ms var(--ease-out-fast); }
    .send :global(svg) { transition:transform 175ms var(--ease-settle); }
    .send:enabled:hover :global(svg) { transform:translateY(-2px); }
    .send:enabled:active { scale:.9; transition-duration:65ms; }
  }
  .cancel { color:var(--muted); font-size:12px; margin-right:12px; }
  .choices { bottom:calc(100% + 5px); left:0; max-height:37dvh; overflow:auto; width:min(325px,100%); }
  .target { padding:6px 8px; margin:0 1px 11px; background:var(--soft); color:var(--accent); font-size:12px; border-radius:8px; }
  .target b { margin-right:8px; }
  .files { display:flex; flex-wrap:wrap; gap:6px; max-height:114px; overflow:auto; margin-bottom:10px; }
  .file { border:1px solid var(--line); border-radius:8px; gap:7px; padding:4px 5px 4px 8px; font-size:12px; max-width:min(240px,100%); }
  .file small { white-space:nowrap; color:var(--muted); }
  @media(max-width:760px) {
    .bottom { padding:5px 11px max(11px,env(safe-area-inset-bottom)); }
    .box { padding:10px 7px 6px; }
    textarea { font-size:16px; }
    .tools { margin-top:4px; }
    .send { margin-right:2px; }
  }
</style>
