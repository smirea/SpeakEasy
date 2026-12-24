<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { ChevronDown, Download, ExternalLink, File, FileText, Mail, Paperclip, X } from "@whimsical-icons/lucide-svelte";
  import { letterParts, parseMessageLink, spaceSlugs, type FileRef, type ListItem, type Message, type RefView } from "@repo/shared";
  import { day, size } from "./api.ts";
  import Avatar from "./Avatar.svelte";
  import Document from "./blocks/Document.svelte";
  import Lightbox from "./blocks/Lightbox.svelte";
  import RefPage from "./RefPage.svelte";
  import type { Room } from "./room.svelte.ts";

  // The booking email, the tickets and whatever else people need for an item, each readable right here.
  let { room, item, edit = false, leave }: {
    room: Room;
    item: ListItem;
    /** Whether people can attach more and take things off. */
    edit?: boolean;
    /** Closes what this is in before going somewhere else. */
    leave?: () => void;
  } = $props();
  const refs = $derived(room.refs(item));
  const pictures = $derived(refs.filter(ref => ref.kind === "image"));
  let viewed = $state.raw<{ files: FileRef[]; at: number }>();
  let adding = $state(false), link = $state(""), problem = $state(""), busy = $state(false), picker = $state<HTMLInputElement>();
  // One that is left open stays open, wherever its item shows.
  const foldOf = (ref: RefView) => `ref:${item.id}:${ref.key}`;
  const isOpen = (ref: RefView) => room.folds.isOpen(foldOf(ref), false);
  const icons = { email: Mail, message: Mail, image: File, file: File, page: FileText, link: ExternalLink };
  const isPicture = (file: FileRef) => /^image\/(jpeg|png|webp|gif|avif)\b/.test(file.type);
  const about = (ref: RefView) => [ref.kind === "page" ? "Page" : ref.from, ref.file && !ref.message ? size(ref.file.size) : "", ref.message ? day(ref.message.at) : ""].filter(Boolean).join(" · ");

  async function add(event: SubmitEvent) {
    event.preventDefault();
    const text = link.trim(), href = /^https?:\/\//i.test(text) ? text : `https://${text}`;
    if (!URL.canParse(href) || !new URL(href).hostname.includes(".") && new URL(href).origin !== location.origin) return void (problem = "Paste the link of a message, a page or a website.");
    problem = "";
    const message = parseMessageLink(href, location.origin, spaceSlugs(room.space)), url = new URL(href), page = url.origin === location.origin ? url.searchParams.get("page") : null;
    busy = true;
    if (await room.updateLists([{ op: "attach", item: item.id, refs: [message ? { message: message.seq } : page ? { page } : { href }] }])) {
      link = "";
      adding = false;
    }
    busy = false;
  }
  async function upload(files: FileList | null) {
    if (!files?.length) return;
    busy = true;
    await room.attach(item, [...files]);
    busy = adding = false;
    if (picker) picker.value = "";
  }
  function show(message: Message) {
    leave?.();
    room.openMessage({ seq: message.seq, thread: message.thread, channelId: message.channel });
  }
</script>

{#snippet file(one: FileRef, among: FileRef[])}
  {#if isPicture(one)}
    <button class="photo" aria-label={one.name} onclick={() => (viewed = { files: among.filter(isPicture), at: among.filter(isPicture).indexOf(one) })}><img src={room.photo(`file:${one.key}`, true)} alt="" loading="lazy" decoding="async"/></button>
  {:else}<a class="inside" href={room.fileUrl(one.key) + "&cover"} target="_blank" rel="noopener"><File size={15}/><span class="truncate">{one.name}</span><small>{size(one.size)}</small></a>{/if}
{/snippet}

{#if refs.length || edit}
  <div class="refs" {@attach feedback(undefined, () => ({ item: item.name, count: refs.length }))}>
    {#each refs as ref (ref.key)}
      {@const Icon = icons[ref.kind]}
      <div class="ref" class:open={isOpen(ref)} {@attach feedback("ItemRef", () => ({ kind: ref.kind, title: ref.title }))}>
        <div class="line">
          {#if ref.kind === "image" && ref.file}
            <button class="main" onclick={() => (viewed = { files: pictures.map(one => one.file!), at: pictures.indexOf(ref) })}>
              <img class="thumb" src={room.photo(`file:${ref.file.key}`, true)} alt="" loading="lazy" decoding="async"/><span class="says"><b>{ref.title}</b><small>{about(ref)}</small></span></button>
          {:else if ref.kind === "file" && ref.file}
            <a class="main" href={room.fileUrl(ref.file.key) + "&cover"} target="_blank" rel="noopener"><i><Icon size={17}/></i><span class="says"><b>{ref.title}</b><small>{about(ref)}</small></span>
              {#if !ref.file.type.startsWith("application/pdf")}<Download size={15}/>{/if}</a>
          {:else if ref.kind === "link"}
            <a class="main" href={ref.href} target="_blank" rel="noopener noreferrer"><i><Icon size={17}/></i><span class="says"><b>{ref.title}</b>{#if ref.from}<small>{ref.from}</small>{/if}</span></a>
          {:else}
            <button class="main" aria-expanded={isOpen(ref)} onclick={() => room.folds.set(foldOf(ref), !isOpen(ref), false)}>
              {#if ref.kind === "message" && ref.message}<Avatar {room} member={room.member(ref.message.author)}/>{:else}<i><Icon size={17}/></i>{/if}<span class="says"><b>{ref.title}</b><small>{about(ref)}</small></span>
              <span class="turn"><ChevronDown size={16}/></span></button>
          {/if}
          {#if edit}<button class="off" aria-label={`Take ${ref.title} off`} title="Take off" onclick={() => void room.updateLists([{ op: "detach", item: item.id, ref: ref.key }])}><X size={14}/></button>{/if}
        </div>
        {#if isOpen(ref)}
          <div class="body">
            {#if ref.page}<RefPage {room} id={ref.page}/>
            {:else if ref.message}
              {@const { message } = ref}
              {#if ref.kind === "email"}<div class="letter">{#each letterParts(ref.body ?? "") as part, i (i)}{#if part.href}<a href={part.href} target="_blank" rel="noopener noreferrer">{part.text}</a>{:else}{part.text}{/if}{/each}</div>
              {:else if message.text}<Document text={message.text} {room}/>{/if}
              {#if message.files.length}<div class="files">{#each message.files as one (one.key)}{@render file(one, message.files)}{/each}</div>{/if}
              {#if edit}<button class="show" onclick={() => show(message)}>Show in chat</button>{/if}
            {/if}
          </div>
        {/if}
      </div>
    {/each}
    {#if edit}
      {#if adding}
        <form class="add" onsubmit={add}>
          <!-- svelte-ignore a11y_autofocus -->
          <input class="field" bind:value={link} autofocus aria-label="Link" placeholder="Paste a link to a message, page or site" autocomplete="off" oninput={() => (problem = "")}/>
          {#if link.trim()}<button class="btn primary" disabled={busy}>Attach</button>
          {:else}<button type="button" class="btn" disabled={busy} onclick={() => picker?.click()}>{busy ? "Uploading…" : "Choose files"}</button>{/if}
          <button type="button" class="off" aria-label="Cancel" onclick={() => { adding = false; link = problem = ""; }}><X size={15}/></button>
        </form>
        {#if problem}<p class="problem">{problem}</p>{/if}
        <input type="file" multiple hidden bind:this={picker} onchange={event => void upload(event.currentTarget.files)}/>
      {:else}<button class="attach" onclick={() => (adding = true)}><Paperclip size={15}/>Attach a ticket, message or link</button>{/if}
    {/if}
  </div>
{/if}
<!-- The copy kept for when there is no signal. -->
{#if viewed}<Lightbox room={{ photo: source => room.photo(source, true) }} photos={viewed.files.map(one => ({ src: `file:${one.key}`, alt: one.name }))} start={viewed.at} close={() => (viewed = undefined)}/>{/if}

<style>
  .refs { display:grid; grid-template-columns:minmax(0,1fr); position:relative; }
  .line { display:flex; align-items:center; }
  .main { display:flex; flex:1; align-items:center; gap:11px; min-width:0; min-height:44px; padding:4px 0; color:var(--muted); text-align:start; text-decoration:none; transition:color 115ms; }
  .main > i, .thumb { flex:none; display:grid; place-items:center; width:36px; height:36px; background:var(--soft); color:var(--dim); object-fit:cover; }
  .says { flex:1; min-width:0; font-size:13.5px; line-height:1.35; }
  .says b { display:block; color:var(--ink); font-weight:560; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .says small { display:block; font-size:12px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .main:hover b, .main:hover > i { color:var(--accent); }
  .turn { display:grid; transition:rotate 150ms var(--ease-out-fast); }
  .open .turn { rotate:180deg; }
  .open .says b { white-space:normal; }
  .off { display:grid; flex:none; place-items:center; width:30px; height:36px; margin-inline-end:-8px; color:var(--muted); opacity:.55; transition:opacity 115ms, color 115ms; }
  .off:hover { color:var(--ink); opacity:1; }
  .body { padding:2px 0 12px 47px; color:var(--dim); font-size:13.5px; line-height:1.5; overflow-wrap:anywhere; animation:reveal 150ms var(--ease-out-fast); --gutter-start:0px; --gutter-end:0px; }
  .letter { white-space:pre-wrap; }
  .letter a { color:var(--accent); }
  .files { display:flex; flex-wrap:wrap; gap:6px; margin-top:8px; }
  .photo { width:88px; height:88px; cursor:zoom-in; }
  .photo img { width:100%; height:100%; object-fit:cover; }
  .inside { display:flex; align-items:center; gap:7px; width:100%; padding:4px 0; color:var(--ink); text-decoration:none; }
  .inside:hover { color:var(--accent); }
  .inside small { color:var(--muted); font-size:12px; }
  .show { margin-top:8px; color:var(--muted); font-size:12.5px; }
  .show:hover { color:var(--accent); }
  .attach { display:flex; align-items:center; gap:7px; justify-self:start; min-height:34px; color:var(--muted); font-size:13px; font-weight:540; }
  .attach:hover { color:var(--accent); }
  .add { display:flex; align-items:center; gap:8px; padding-block:5px; animation:reveal 150ms var(--ease-out-fast); }
  .add .field { flex:1; min-width:0; }
  .add .btn { flex:none; }
  .problem { color:var(--danger); font-size:12.5px; }
</style>
