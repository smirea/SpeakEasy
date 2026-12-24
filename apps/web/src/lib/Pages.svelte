<script lang="ts">
  import {
    ArrowLeft,
    Check,
    Download,
    Ellipsis,
    FileText,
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
  import { tick } from "svelte";
  import { parseDoc, type Artifact } from "@repo/shared";
  import type { Room } from "./room.svelte.ts";
  import { day, time } from "./api.ts";
  import { pageText } from "./offline.ts";
  import { shareLink } from "./share.ts";
  import { provideActive, whenActive } from "./activity.svelte.ts";
  import Confirm from "./Confirm.svelte";
  import Embedded from "./Embedded.svelte";
  import Document from "./blocks/Document.svelte";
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
    /** The item someone followed here from a list. */
    focus?: string;
    compact: boolean;
    expanded: boolean;
    close: () => void;
    onDraft: (text: string) => void;
  } = $props();
  const isActive = provideActive(() => visible);
  let menu = $state(false);
  /** The page the question is about. Someone else can delete it meanwhile, and another one takes its place on screen. */
  let deleting = $state.raw<Artifact>();
  const page = $derived(room.pinnedPage?.id === current.id ? room.pinnedPage : current);
  const author = $derived(room.member(page.author));
  const url = $derived(room.contentUrl(page.key));
  const downloadName = $derived(page.title.toLowerCase().endsWith(".md") ? page.title : page.title + ".md");

  $effect.pre(() => {
    if (!isActive()) menu = false;
  });

  whenActive(
    document,
    "keydown",
    e => {
      if (!e.defaultPrevented && e.key === "Escape") {
        e.preventDefault();
        menu = false;
      }
    },
    { when: () => menu },
  );

  let articleEl = $state<HTMLDivElement>();
  const articleScroll = new Map<string, number>();
  let lastArticleKey = "";
  $effect(() => {
    void current.id;
    menu = false;
  });
  const versions = createQuery(() => ({
    queryKey: ["versions", room.space.id, current.id, current.version],
    queryFn: () => room.call<Artifact[]>(`artifacts?id=${encodeURIComponent(current.id)}`),
    enabled: isActive() && menu,
    staleTime: Infinity,
    gcTime: Infinity,
  }));
  const content = createQuery(() => ({
    queryKey: ["page", room.space.id, page.id, page.key],
    placeholderData: (previous: string | undefined, query) => (query?.queryKey[2] === page.id ? previous : undefined),
    queryFn: () => pageText(room.space.id, url),
    networkMode: "always",
    staleTime: Infinity,
    gcTime: Infinity,
  }));
  const parts = $derived(content.data === undefined ? [] : parseDoc(content.data).parts);
  /** A page that is one piece of HTML gets all the room and scrolls itself. */
  const whole = $derived(parts.length === 1 && parts[0].kind === "html" ? parts[0].key : undefined);
  const sections = $derived(parts.flatMap(part => (part.kind === "text" ? [...part.text.matchAll(/^##[ \t]+(.+?)[ \t]*#*$/gm)].map(([, title]) => title.replace(/[*_`]|\[(.*?)\]\(.*?\)/g, "$1")) : [])));
  let section = $state(-1);
  const headings = () => [...(articleEl?.querySelectorAll<HTMLElement>(".rich h2") ?? [])];
  function scrolled() {
    if (!articleEl) return;
    articleScroll.set(page.id, articleEl.scrollTop);
    const top = articleEl.getBoundingClientRect().top + 90;
    // Nothing is marked above the first heading, and the last one is at the end, however short its part is.
    section = articleEl.scrollTop && articleEl.scrollTop + articleEl.clientHeight >= articleEl.scrollHeight - 4 ? sections.length - 1 : headings().findLastIndex(heading => heading.getBoundingClientRect().top < top);
  }
  // A page opens where it was left, or on the item someone came from a list for.
  $effect(() => {
    if (!articleEl || content.data === undefined) return;
    const id = page.id, item = focus;
    if (id !== lastArticleKey) {
      lastArticleKey = id;
      articleEl.scrollTop = articleScroll.get(id) ?? 0;
    }
    if (item) void tick().then(() => {
      const target = articleEl?.querySelector<HTMLElement>(`[data-item="${item}"]`);
      target?.scrollIntoView({ block: "center" });
      target?.animate([{ backgroundColor: "var(--accent-soft)" }, {}], { duration: 1200, easing: "ease-out" });
    });
  });
  // Whoever runs the agent that published it, or an admin.
  const canDelete = $derived(room.admin || room.integrationMap.get(current.creator ?? current.author)?.owner === room.user);
  async function share() {
    const channel = room.channelById(current.channel);
    if (!channel) return;
    const said = await shareLink(current.title, `${location.origin}${room.path(channel)}?page=${current.id}`);
    if (said) room.toast(said);
  }
  function choose(tab: Artifact) {
    menu = false;
    select(tab);
  }
</script>

{#snippet byline()}
  <div class="byline" {@attach feedback("PageByline", () => ({ version: page.version, latest: current.version }))}>
    <Avatar {room} member={author} size={20}/><span class="truncate" class:agent-name={author.kind==="agent"}>{author.name}</span><span>· {day(page.at)}</span>
  </div>
{/snippet}

{#snippet options()}
  <div class="anchor">
    <button class="icon" aria-label="Page options" aria-haspopup="menu" aria-expanded={menu} onclick={()=>menu=!menu}><Ellipsis size={18}/></button>
    {#if menu}
      <button class="away" aria-label="Close menu" onclick={()=>menu=false}></button>
      <div {@attach popover} out:finishGesture class="popover" role="menu" {@attach feedback("PageOptions", () => ({ count: versions.data?.length, status: versions.status }))}>
        <button class="menu-item" role="menuitem" onclick={()=>{menu=false;void share();}}><Share size={15}/>Share</button>
        <a class="menu-item" role="menuitem" href={url} download={downloadName} onclick={()=>menu=false}><Download size={15}/>Download</a>
        {#if canDelete}<button class="menu-item danger" role="menuitem" onclick={()=>{menu=false;deleting=current;}}><Trash2 size={15}/>Delete page</button>{/if}
        <hr/>
        {#if versions.data}
          {#each versions.data as item (item.version)}
            {@const writer = room.member(item.author)}
            <button class="menu-item" role="menuitemradio" aria-checked={item.version===page.version}
              onclick={()=>{room.pinnedPage=item.version===current.version?null:item;menu=false;}}>
              <b class="num">v{item.version}</b>
              <span class="grow truncate"><span class:agent-name={writer.kind==="agent"}>{writer.name}</span> <small>{day(item.at)}, {time(item.at, room.timeFormat)}</small></span>
              {#if item.version===page.version}<Check size={15}/>{/if}
            </button>
          {/each}
        {:else if versions.isError}
          <button class="menu-item" onclick={()=>versions.refetch()}>Retry loading versions</button>
        {:else}<p class="hint">Loading versions…</p>{/if}
      </div>
    {/if}
  </div>
{/snippet}

<div class="reader" {@attach feedback(undefined, () => ({ compact, expanded, menu }))}>
  <div class="titlebar" {@attach feedback("PageTabs", () => ({ count: pages.length }))}>
    {#if compact}<button class="icon" aria-label="Back" onclick={close}><ArrowLeft size={19}/></button>{/if}
    <div class="tabs" role="tablist" aria-label="Channel pages">
      {#each pages as tab (tab.id)}
        <button class="tab" role="tab" aria-selected={tab.id===current.id} class:active={tab.id===current.id} title={tab.title} onclick={()=>choose(tab)}>
          <FileText size={16}/>
          <span class="truncate">{tab.title}</span>
        </button>
      {/each}
    </div>
    {@render options()}
    {#if !compact}
      <button class="icon" aria-label={expanded?"Restore page":"Expand page"} title={expanded?"Restore":"Expand"} onclick={()=>expanded=!expanded}>
        {#if expanded}<Minimize2 size={16} active="selected"/>{:else}<Maximize2 size={16}/>{/if}
      </button>
      <button class="icon" aria-label="Close pages" onclick={close}><X size={18}/></button>
    {/if}
  </div>
  {#if page.version!==current.version}
    <div class="past">Viewing v{page.version}<button class="link" onclick={()=>room.pinnedPage=null}>Back to latest (v{current.version})</button></div>
  {/if}
  {#if whole}
    <div class="content" role="tabpanel" aria-label={page.title} {@attach feedback("PageContent", () => ({ version: page.version }))}>
      <Embedded {room} fileKey={whole} title={page.title} active={isActive()} {page} fill {onDraft}/>
    </div>
  {:else}
    {#if sections.length > 2}
      <nav class="outline" aria-label="Sections">
        {#each sections as title, i (i)}
          <button class:active={section===i} onclick={()=>headings()[i]?.scrollIntoView({ block: "start", behavior: "smooth" })}
            {@attach node => { if (section === i) node.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" }); }}>{title}</button>
        {/each}
      </nav>
    {/if}
    <div class="content article" bind:this={articleEl} onscroll={scrolled} role="tabpanel" aria-label={page.title}
      {@attach feedback("PageContent", () => ({ version: page.version }))}>
      {#if content.data}
        <div class="page"><Document text={content.data} {room} article place={{ page, onDraft }} {byline}/></div>
      {:else if content.isError}
        <div class="page stack muted">Couldn’t load this version. <button class="btn" onclick={()=>content.refetch()}>Retry</button></div>
      {:else}<span class="page muted">Loading page…</span>{/if}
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
  /* The outline belongs to the open tab, so one line closes both. */
  .titlebar:has(+ .outline) { border-bottom-color:transparent; }
  .titlebar:has(+ .outline) .tab.active { border-color:transparent; }
  .tabs { overflow:auto; display:flex; flex:1; gap:16px; height:100%; margin-right:9px; scrollbar-width:none; }
  .tab { display:flex; align-items:center; gap:8px; max-width:100%; flex-shrink:0; padding-top:2px; font-weight:550; font-size:13px; letter-spacing:-.01em; color:var(--muted); border-bottom:2px solid transparent; }
  .tab :global(svg) { color:var(--muted); }
  .tab:hover {color:var(--ink);}
  .tab.active { border-color:var(--accent); color:var(--ink); font-weight:620; }
  .tab.active :global(svg) { color:var(--accent); }
  .tab.active span { animation:reveal 140ms var(--ease-out-fast); }
  .byline { display:flex; align-items:center; gap:7px; margin-bottom:12px; color:var(--muted); font-size:12.5px; }
  .anchor { position:relative; flex:none; }
  .popover { right:0; top:calc(100% + 4px); min-width:236px; max-height:60dvh; overflow:auto; }
  .popover:popover-open { right:anchor(right); top:calc(anchor(bottom) + 4px); }
  .popover small { display:block; color:var(--muted); font-size:11.5px; }
  .popover b { flex:none; color:var(--muted); font-size:12.5px; font-weight:600; font-variant-numeric:tabular-nums; }
  .away { position:fixed; inset:0; z-index:10; cursor:default; }
  .content { min-height:0; flex:1; overflow:auto; overscroll-behavior:contain; }
  .article { container:page / inline-size; scroll-padding-top:18px; }
  /* Words, places and choices all start on one line. Text keeps a readable width, and maps and strips use everything beside it. */
  .page {
    --gutter-start:max(clamp(16px,4.4cqw,56px), calc((100cqw - 1440px) / 2)); --gutter-end:var(--gutter-start);
    display:block; padding:28px var(--gutter-end) 72px var(--gutter-start);
  }
  .page:has(> :global(.document > .opening)) { padding-top:0; }
  .outline { display:flex; flex:none; gap:20px; padding:0 19px; overflow-x:auto; scrollbar-width:none; border-bottom:1px solid var(--line); }
  .outline button { flex:none; padding:9px 0 8px; border-bottom:2px solid transparent; color:var(--muted); font-size:12.5px; font-weight:540; white-space:nowrap; }
  .outline button:hover { color:var(--ink); }
  .outline .active { border-color:var(--accent); color:var(--ink); }
  .past { padding:8px 16px; display:flex; justify-content:space-between; font-size:12px; color:var(--warn); background:var(--warning-bg); }
  @media(max-width:760px) { .titlebar {padding-left:6px;gap:6px;} }
</style>
