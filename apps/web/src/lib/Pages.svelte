<script lang="ts">
  import {
    ArrowLeft,
    ChevronDown,
    Download,
    FileText,
    MapPinned,
    History,
    Maximize2,
    Minimize2,
    X,
    Check,
    CodeXml,
  } from "@lucide/svelte";
  import { createQuery } from "@tanstack/svelte-query";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { popover } from "./popover.ts";
  import type { Artifact } from "@repo/shared";
  import type { Room } from "./room.svelte.ts";
  import { day, frameUrl, time } from "./api.ts";
  import Embedded from "./Embedded.svelte";
  import PlaceMap from "./PlaceMap.svelte";
  import RichText from "./RichText.svelte";
  import Avatar from "./Avatar.svelte";

  let {
    room,
    compact,
    expanded = $bindable(false),
    close,
    onDraft,
  }: {
    room: Room;
    compact: boolean;
    expanded: boolean;
    close: () => void;
    onDraft: (text: string) => void;
  } = $props();
  let history = $state(false);
  let pinned = $state.raw<Artifact | null>(null);
  const current = $derived(room.page);
  const page = $derived(pinned?.id === current.id ? pinned : current);
  const author = $derived(room.member(page.author));
  const url = $derived(`${room.base}/content?key=${page.key}`);
  const versions = createQuery(() => ({
    queryKey: ["versions", room.space.id, current.id, current.version],
    queryFn: () => room.call<Artifact[]>(`artifacts?id=${current.id}`),
    enabled: history,
    staleTime: Infinity,
  }));
  const content = createQuery(() => ({
    queryKey: ["page", room.space.id, page.id, page.key, page.format],
    placeholderData: (previous: string | undefined, query) => (page.format === "markdown" && query?.queryKey[2] === page.id && query.queryKey[4] === "markdown" ? previous : undefined),
    queryFn: async () => {
      const res = await fetch(url);
      if (!res.ok) throw new Error("Page unavailable");
      return res.text();
    },
    enabled: page.format !== "html",
    staleTime: Infinity,
  }));
  function choose(tab: Artifact) {
    history = false;
    pinned = null;
    room.openPage(tab);
  }
</script>

<svelte:document onkeydown={e=>{if(history && !e.defaultPrevented && e.key==="Escape"){e.preventDefault();history=false;}}}/>

<div class="reader" {@attach feedback(undefined, () => ({ compact, expanded, history }))}>
  <div class="titlebar" {@attach feedback("PageTabs", () => ({ count: room.pages.length }))}>
    {#if compact}<button class="icon" aria-label="Back to conversation" onclick={close}><ArrowLeft size={19}/></button>{/if}
    <div class="tabs" role="tablist" aria-label="Channel pages">
      {#each room.pages as tab (tab.id)}
        <button class="tab" role="tab" aria-selected={tab.id===current.id} class:active={tab.id===current.id} title={tab.title} onclick={()=>choose(tab)}>
          {#if tab.format==="html"}<CodeXml size={17}/>{:else if tab.format==="map"}<MapPinned size={16}/>{:else}<FileText size={16}/>{/if}
          <span class="truncate">{tab.title}</span>
        </button>
      {/each}
    </div>
    {#if !compact}
      <button class="icon" aria-label={expanded?"Restore page":"Expand page"} title={expanded?"Restore":"Expand"} onclick={()=>expanded=!expanded}>{#if expanded}<Minimize2 size={16}/>{:else}<Maximize2 size={16}/>{/if}</button>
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
    <a href={url} class="icon tiny" download={page.title+(page.format==="markdown"?".md":page.format==="map"?".json":".html")} aria-label="Download page" title="Download page"><Download size={14}/></a>
    {#if history}
      <button class="away" aria-label="Close history" onclick={()=>history=false}></button>
      <div {@attach popover} class="popover" {@attach feedback("VersionHistory", () => ({ count: versions.data?.length, status: versions.status }))}>
        <h3>Version history</h3>
        {#if versions.data}
          {#each versions.data as item}
            {@const writer = room.member(item.author)}
            <button class="menu-item" aria-current={item.version===page.version ? "true" : undefined}
              onclick={()=>{pinned=item.version===current.version?null:item;history=false;}}>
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
    <div class="past">Viewing v{page.version}<button class="link" onclick={()=>pinned=null}>Back to latest (v{current.version})</button></div>
  {/if}
  {#key page.id}
    <div class="content" class:article={page.format==="markdown"} role="tabpanel" aria-label={page.title}
      {@attach feedback("PageContent", () => ({ format: page.format, version: page.version }))}>
      {#if page.format==="html"}
        <Embedded src={frameUrl(page.key)} title={page.title} page {onDraft}/>
      {:else if page.format==="map" && content.data}
        {#key page.key}<PlaceMap pins={JSON.parse(content.data)} />{/key}
      {:else if content.data}
        <RichText text={content.data} {room} article/>
      {:else if content.isError}
        <div class="stack muted">Couldn’t load this version. <button class="btn" onclick={()=>content.refetch()}>Retry</button></div>
      {:else}<span class="muted">Loading page…</span>{/if}
    </div>
  {/key}
</div>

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
