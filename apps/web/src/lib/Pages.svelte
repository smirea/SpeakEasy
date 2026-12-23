<script lang="ts">
  import {
    ArrowLeft,
    Check,
    ChevronDown,
    CodeXml,
    Download,
    FileText,
    History,
    Maximize2,
    Minimize2,
    Share,
    Trash2,
    X,
  } from "@whimsical-icons/lucide-svelte";
  import { createQuery } from "@tanstack/svelte-query";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { finishGesture } from "@whimsical-icons/lucide-svelte/runtime";
  import { popover } from "./popover.ts";
  import type { Artifact } from "@repo/shared";
  import type { Room } from "./room.svelte.ts";
  import { day, time } from "./api.ts";
  import { pageText } from "./offline.ts";
  import { shareLink } from "./share.ts";
  import { provideActive, whenActive } from "./activity.svelte.ts";
  import { isMobileViewport, retainStableLru } from "./cache.ts";
  import Confirm from "./Confirm.svelte";
  import Embedded from "./Embedded.svelte";
  import RichText from "./RichText.svelte";
  import Avatar from "./Avatar.svelte";

  let {
    room,
    pages,
    current,
    visible = true,
    choose: select,
    focus,
    compact,
    expanded = $bindable(false),
    close,
    onDraft,
  }: {
    room: Room;
    pages: Artifact[];
    current: Artifact;
    visible?: boolean;
    choose: (page: Artifact) => void;
    focus?: { list: string; key: string };
    compact: boolean;
    expanded: boolean;
    close: () => void;
    onDraft: (text: string) => void;
  } = $props();
  const isActive = provideActive(() => visible);
  let history = $state(false);
  /** The page the question is about. Someone else can delete it meanwhile, and another one takes its place on screen. */
  let deleting = $state.raw<Artifact>();
  const page = $derived(room.pinnedPage?.id === current.id ? room.pinnedPage : current);
  const author = $derived(room.member(page.author));
  const url = $derived(room.contentUrl(page.key));
  const downloadName = $derived.by(() => {
    const ext = page.format === "markdown" ? ".md" : ".html";
    return page.title.toLowerCase().endsWith(ext) ? page.title : page.title + ext;
  });

  // Keep recently viewed HTML artifact iframes alive in stable DOM order across tab and channel switches.
  type FrameSlot = { key: string; id: string; title: string; version: number };
  let frameSlots = $state.raw<FrameSlot[]>([]);
  const frameRecency: string[] = [];
  const frameMeta = new Map<string, FrameSlot>();

  $effect.pre(() => {
    if (!isActive()) {
      history = false;
      return;
    }
    if (page.format !== "html") return;
    const entry: FrameSlot = { key: page.key, id: page.id, title: page.title, version: page.version };
    frameMeta.set(entry.id, entry);
    const limit = isMobileViewport() ? 2 : 4;
    const nextIds = retainStableLru(
      frameSlots.map(item => item.id),
      frameRecency,
      entry.id,
      limit,
    );
    const prevIds = frameSlots.map(item => item.id);
    const changed =
      nextIds.length !== prevIds.length ||
      nextIds.some((id, i) => id !== prevIds[i]) ||
      frameSlots.some(item => item.id === entry.id && (item.key !== entry.key || item.title !== entry.title || item.version !== entry.version));
    if (changed) frameSlots = nextIds.map(id => frameMeta.get(id)!);
  });

  whenActive(
    document,
    "keydown",
    e => {
      if (!e.defaultPrevented && e.key === "Escape") {
        e.preventDefault();
        history = false;
      }
    },
    { when: () => history },
  );

  let articleEl = $state<HTMLDivElement>();
  const articleScroll = new Map<string, number>();
  let lastArticleKey = "";
  $effect(() => {
    if (page.format !== "markdown" || !articleEl) return;
    const key = page.id;
    if (key !== lastArticleKey) {
      lastArticleKey = key;
      articleEl.scrollTop = articleScroll.get(key) ?? 0;
    }
  });

  $effect(() => {
    void current.id;
    history = false;
  });
  const versions = createQuery(() => ({
    queryKey: ["versions", room.space.id, current.id, current.version],
    queryFn: () => room.call<Artifact[]>(`artifacts?id=${encodeURIComponent(current.id)}`),
    enabled: isActive() && history,
    staleTime: Infinity,
    gcTime: Infinity,
  }));
  const content = createQuery(() => ({
    queryKey: ["page", room.space.id, page.id, page.key],
    placeholderData: (previous: string | undefined, query) => (query?.queryKey[2] === page.id ? previous : undefined),
    queryFn: () => pageText(room.space.id, url),
    networkMode: "always",
    enabled: page.format === "markdown",
    staleTime: Infinity,
    gcTime: Infinity,
  }));
  // Whoever runs the agent that published it, or an admin.
  const canDelete = $derived(room.admin || room.integrationMap.get(current.creator ?? current.author)?.owner === room.user);
  async function share() {
    const channel = room.channelById(current.channel);
    if (!channel) return;
    const said = await shareLink(current.title, `${location.origin}${room.path(channel)}?page=${current.id}`);
    if (said) room.toast(said);
  }
  function choose(tab: Artifact) {
    history = false;
    select(tab);
  }
</script>

<div class="reader" {@attach feedback(undefined, () => ({ compact, expanded, history }))}>
  <div class="titlebar" {@attach feedback("PageTabs", () => ({ count: pages.length }))}>
    {#if compact}<button class="icon" aria-label="Back" onclick={close}><ArrowLeft size={19}/></button>{/if}
    <div class="tabs" role="tablist" aria-label="Channel pages">
      {#each pages as tab (tab.id)}
        <button class="tab" role="tab" aria-selected={tab.id===current.id} class:active={tab.id===current.id} title={tab.title} onclick={()=>choose(tab)}>
          {#if tab.format==="html"}<CodeXml size={17}/>{:else}<FileText size={16}/>{/if}
          <span class="truncate">{tab.title}</span>
        </button>
      {/each}
    </div>
    {#if !compact}
      <button class="icon" aria-label={expanded?"Restore page":"Expand page"} title={expanded?"Restore":"Expand"} onclick={()=>expanded=!expanded}>
        {#if expanded}<Minimize2 size={16} active="selected"/>{:else}<Maximize2 size={16}/>{/if}
      </button>
      <button class="icon" aria-label="Close pages" onclick={close}><X size={18}/></button>
    {/if}
  </div>
  <div class="byline" {@attach feedback("PageByline", () => ({ version: page.version, latest: current.version }))}>
    <Avatar {room} member={author} size={21}/>
    <span class="truncate" class:agent-name={author.kind==="agent"}>{author.name}</span><span class="when truncate">· {day(page.at)}, {time(page.at)}</span>
    <div class="grow"></div>
    <button class="versions" aria-label="Version history" aria-expanded={history} onclick={()=>history=!history}>
      <History size={14}/> v{page.version} <ChevronDown size={13}/>
    </button>
    <button class="icon tiny" aria-label="Share page" title="Share page" onclick={share}><Share size={14}/></button>
    <a href={url} class="icon tiny" download={downloadName} aria-label="Download page" title="Download page"><Download size={14}/></a>
    {#if canDelete}
      <button class="icon tiny" aria-label="Delete page" title="Delete page" onclick={()=>deleting=current}><Trash2 size={14}/></button>
    {/if}
    {#if history}
      <button class="away" aria-label="Close history" onclick={()=>history=false}></button>
      <div {@attach popover} out:finishGesture class="popover" {@attach feedback("VersionHistory", () => ({ count: versions.data?.length, status: versions.status }))}>
        <h3>Version history</h3>
        {#if versions.data}
          {#each versions.data as item (item.version)}
            {@const writer = room.member(item.author)}
            <button class="menu-item" aria-current={item.version===page.version ? "true" : undefined}
              onclick={()=>{room.pinnedPage=item.version===current.version?null:item;history=false;}}>
              <b>v{item.version}</b>
              <span class="grow truncate"><span class:agent-name={writer.kind==="agent"}>{writer.name}</span> <small>{day(item.at)} · {time(item.at)}</small></span>
              {#if item.version===page.version}<Check size={15}/>{/if}
            </button>
          {/each}
        {:else if versions.isError}
          <button class="menu-item" onclick={()=>versions.refetch()}>Retry loading versions</button>
        {:else}<p class="hint">Loading…</p>{/if}
      </div>
    {/if}
  </div>
  {#if page.version!==current.version}
    <div class="past">Viewing v{page.version}<button class="link" onclick={()=>room.pinnedPage=null}>Back to latest (v{current.version})</button></div>
  {/if}
  {#each frameSlots as frame (frame.id)}
    {@const isShowing = page.format === "html" && page.id === frame.id}
    <div class="content" hidden={!isShowing} inert={!isShowing}
      role={isShowing ? "tabpanel" : undefined} aria-label={isShowing ? frame.title : undefined}
      {@attach feedback("PageContent", () => ({ format: "html", version: frame.version }))}>
      <Embedded fileKey={frame.key} title={frame.title} active={isShowing}
        artifact={{ room, id: frame.id, version: frame.version }} focus={isShowing ? focus : undefined} {onDraft}/>
    </div>
  {/each}
  {#if page.format === "markdown"}
    <div class="content article" bind:this={articleEl}
      onscroll={() => { if (articleEl) articleScroll.set(page.id, articleEl.scrollTop); }}
      role="tabpanel" aria-label={page.title}
      {@attach feedback("PageContent", () => ({ format: page.format, version: page.version }))}>
      {#if content.data}
        <RichText text={content.data} {room} article/>
      {:else if content.isError}
        <div class="stack muted">Couldn’t load this version. <button class="btn" onclick={()=>content.refetch()}>Retry</button></div>
      {:else}<span class="muted">Loading page…</span>{/if}
    </div>
  {/if}
</div>

{#if deleting}
  {@const { id, title, version } = deleting}
  <Confirm title="Delete page?" action="Delete" close={()=>deleting=undefined}
    run={()=>room.call("artifacts", { id }, "DELETE")}>
    <p>“{title}” goes for everyone, with {version > 1 ? `all ${version} of its versions` : "its history"}. This can’t be undone.</p>
  </Confirm>
{/if}

<style>
  .reader { height:100%; display:flex; flex-direction:column; min-width:0; }
  .titlebar { display:flex; align-items:center; padding:0 12px 0 16px; border-bottom:1px solid var(--line); height:var(--header); flex:none; }
  .tabs { overflow:auto; display:flex; flex:1; gap:16px; height:100%; margin-right:9px; scrollbar-width:none; }
  .tab { display:flex; align-items:center; gap:8px; max-width:100%; flex-shrink:0; padding-top:2px; font-weight:550; font-size:13px; letter-spacing:-.01em; color:var(--muted); border-bottom:2px solid transparent; }
  .tab :global(svg) { color:var(--muted); }
  .tab:hover {color:var(--ink);}
  .tab.active { border-color:var(--accent); color:var(--ink); font-weight:620; }
  .tab.active :global(svg) { color:var(--accent); }
  .tab.active span { animation:reveal 140ms var(--ease-out-fast); }
  .byline { position:relative; display:flex; align-items:center; padding:8px 16px 8px 19px; gap:6px; font-size:12px; font-weight:460; color:var(--dim); border-bottom:1px solid var(--line); }
  .when { color:var(--muted); font-size:11.5px; font-weight:410; }
  .versions { border-radius:6px; padding:5px 6px; font-size:12px; display:flex; align-items:center; gap:5px; flex:none; }
  .versions:hover { background:var(--soft); }
  .popover { right:12px; top:90%; min-width:224px; max-width:94%; max-height:50dvh; overflow:auto; }
  .popover:popover-open { right:calc(anchor(right) + 12px); top:anchor(90%); max-width:calc(anchor-size(width) * .94); }
  .popover h3 { margin:8px 10px; font-size:13px; letter-spacing:0; }
  .popover small { display:block; color:var(--muted); font-size:11px; }
  .popover b { padding:4px 7px; font-size:12px; color:var(--accent); background:var(--accent-soft); border-radius:6px; }
  .away { position:fixed; inset:0; z-index:10; cursor:default; }
  .content { min-height:0; flex:1; overflow:auto; overscroll-behavior:contain; }
  .article { padding:28px clamp(22px,6%,70px) 60px; }
  .past { padding:8px 16px; display:flex; justify-content:space-between; font-size:12px; color:var(--warn); background:var(--warning-bg); }
  @media(max-width:760px) { .titlebar {padding-left:6px;gap:6px;} }
</style>
