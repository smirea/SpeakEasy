<script lang="ts">
  import {
    ArrowLeft,
    Check,
    ChevronDown,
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
  let history = $state(false);
  /** The page the question is about. Someone else can delete it meanwhile, and another one takes its place on screen. */
  let deleting = $state.raw<Artifact>();
  const page = $derived(room.pinnedPage?.id === current.id ? room.pinnedPage : current);
  const author = $derived(room.member(page.author));
  const url = $derived(room.contentUrl(page.key));
  const downloadName = $derived(page.title.toLowerCase().endsWith(".md") ? page.title : page.title + ".md");

  $effect.pre(() => {
    if (!isActive()) history = false;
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
    history = false;
    select(tab);
  }
</script>

{#snippet byline()}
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
{/snippet}

<div class="reader" {@attach feedback(undefined, () => ({ compact, expanded, history }))}>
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
    {@render byline()}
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
      <!-- Who wrote it scrolls away with the page, so a phone keeps its height for reading. -->
      {@render byline()}
      {#if content.data}
        <div class="page"><Document text={content.data} {room} article place={{ page, onDraft }}/></div>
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
  .tabs { overflow:auto; display:flex; flex:1; gap:16px; height:100%; margin-right:9px; scrollbar-width:none; }
  .tab { display:flex; align-items:center; gap:8px; max-width:100%; flex-shrink:0; padding-top:2px; font-weight:550; font-size:13px; letter-spacing:-.01em; color:var(--muted); border-bottom:2px solid transparent; }
  .tab :global(svg) { color:var(--muted); }
  .tab:hover {color:var(--ink);}
  .tab.active { border-color:var(--accent); color:var(--ink); font-weight:620; }
  .tab.active :global(svg) { color:var(--accent); }
  .tab.active span { animation:reveal 140ms var(--ease-out-fast); }
  .byline { position:relative; display:flex; align-items:center; padding:8px 16px 8px 19px; gap:6px; font-size:12px; font-weight:460; color:var(--dim); }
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
  .article { container-type:inline-size; scroll-padding-top:18px; }
  /* Text keeps a readable width. Pictures, maps and strips use everything beside it. */
  .page {
    --gutter-start:max(clamp(16px,5cqw,56px), calc((100cqw - 700px) / 2)); --gutter-end:var(--gutter-start);
    display:block; padding:28px var(--gutter-end) 72px var(--gutter-start);
  }
  .page:has(> :global(.document > .block.first)) { padding-top:0; }
  .outline { display:flex; flex:none; gap:20px; padding:0 19px; overflow-x:auto; scrollbar-width:none; border-bottom:1px solid var(--line); }
  .outline button { flex:none; padding:9px 0 8px; border-bottom:2px solid transparent; color:var(--muted); font-size:12.5px; font-weight:540; white-space:nowrap; }
  .outline button:hover { color:var(--ink); }
  .outline .active { border-color:var(--accent); color:var(--ink); }
  .past { padding:8px 16px; display:flex; justify-content:space-between; font-size:12px; color:var(--warn); background:var(--warning-bg); }
  @media(max-width:760px) { .titlebar {padding-left:6px;gap:6px;} }
</style>
