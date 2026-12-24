<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { mount, unmount } from "svelte";
  import { markdown, type MarkdownMode } from "#lib/markdown.ts";
  import { getCachedPreview } from "./cache.ts";
  import ChannelRef from "./ChannelRef.svelte";
  import Mention from "./Mention.svelte";
  import MessageRef from "./MessageRef.svelte";
  import UnitValue from "./UnitValue.svelte";
  import LinkPreview from "./LinkPreview.svelte";
  import type { Room } from "./room.svelte.ts";

  let {
    text,
    room,
    article = false,
    inline = false,
    preview = false,
    scope,
  }: {
    text: string;
    room: Room;
    article?: boolean;
    inline?: boolean;
    preview?: boolean;
    /** What remembers its folded notes: the page this text is part of. */
    scope?: string;
  } = $props();

  // An edit to a quote or reaction can replace the message without changing its body.
  const body = $derived(text);
  const mode = $derived<MarkdownMode>(inline ? "inline" : preview ? "preview" : article ? "article" : "full");
  let links = $state.raw(new Map<string, HTMLAnchorElement[]>());
  let visible = $state(false);

  function render(content: HTMLElement) {
    const mounted: Array<
      ReturnType<typeof Mention> | ReturnType<typeof ChannelRef> | ReturnType<typeof MessageRef> | ReturnType<typeof UnitValue>
    > = [];
    const fragment = markdown(
      body,
      room,
      {
        mention(member) {
          const target = document.createElement("span");
          mounted.push(mount(Mention, { target, props: { room, member } }));
          return target;
        },
        channel(channel, interactive) {
          const target = document.createElement("span");
          mounted.push(mount(ChannelRef, { target, props: { room, channel, interactive } }));
          return target;
        },
        message(link, interactive) {
          const target = document.createElement("span");
          mounted.push(mount(MessageRef, { target, props: { room, link, interactive, compact: !interactive } }));
          return target;
        },
        fold(title, details, open) {
          const key = `note:${scope ?? body.length}:${title}`;
          details.open = room.folds.isOpen(key, open);
          details.addEventListener("toggle", () => room.folds.set(key, details.open, open));
        },
        unit(match, insideLink) {
          const target = document.createElement("span");
          mounted.push(mount(UnitValue, { target, props: { room, match, insideLink } }));
          return target;
        },
      },
      mode,
    );
    content.replaceChildren(fragment);
    let observer: IntersectionObserver | undefined;
    if (mode === "full") {
      // Use the sanitized Markdown links, so code, page references and image sources stay untouched.
      const groups = new Map<string, HTMLAnchorElement[]>();
      for (const link of content.querySelectorAll<HTMLAnchorElement>("a[target=_blank]")) {
        if (!link.hostname || link.origin === location.origin || link.username || link.password) continue;
        const normalized = new URL(link.href);
        normalized.hash = "";
        const href = normalized.href;
        const group = groups.get(href);
        if (group) group.push(link);
        else if (groups.size < 10) groups.set(href, [link]);
      }
      links = groups;
      const needsFetch = [...groups.keys()].some(href => !getCachedPreview(href).hit);
      if (!needsFetch) {
        visible = true;
      } else if (!visible) {
        observer = new IntersectionObserver(entries => {
          if (entries.some(entry => entry.isIntersecting)) {
            visible = true;
            observer?.disconnect();
          }
        }, { rootMargin: "400px" });
        observer.observe(content);
      }
    } else if (links.size) {
      links = new Map();
    }
    return () => {
      observer?.disconnect();
      for (const component of mounted) void unmount(component);
    };
  }
</script>

{#if inline}
  <span {@attach render} {@attach feedback(undefined, () => ({ inline }))}></span>
{:else}
  <div class="rich" class:article class:preview {@attach render} {@attach feedback(undefined, () => ({ inline, article, preview }))}></div>
  {#if mode === "full" && links.size}
    <div class="previews" {@attach feedback("LinkPreviews", () => ({ count: links.size }))}>
      {#each links as [href, anchors] (href)}
        <LinkPreview {room} {href} {anchors} fetchEnabled={visible}/>
      {/each}
    </div>
  {/if}
{/if}

<style>
  .previews {
    container-type: inline-size;
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(215px, 100%), 1fr));
    gap: 10px;
    max-width: 760px;
  }
  .previews:has(> :global(a)) { margin-block: 8px 3px; }
  .rich {
    min-width: 0;
    color: var(--ink);
    font: 14px/1.53 var(--font);
    overflow-wrap: anywhere;
  }
  /* Words keep a readable width. What compares things takes all there is. */
  .article { font-size: 15px; line-height: 1.6; }
  .article > :global(:is(p, ul, ol, blockquote, .code-block, .callout, .terms, h1, h2, h3, h4)) { max-width: 72ch; }
  .rich :global {
    & > :first-child { margin-top: 0; }
    & > :last-child { margin-bottom: 0; }
    p, ul, ol, blockquote, .table, .bill, .terms, .code-block { margin-block: .65em; }
    h1, h2, h3, h4, h5, h6 {
      margin: 1.2em 0 .45em;
      font-weight: 650;
      line-height: 1.25;
      letter-spacing: -.02em;
    }
    h1 { font-size: 1.42em; }
    h2 { font-size: 1.22em; }
    h3 { font-size: 1.08em; }
    strong, th { font-weight: 650; }
    hr { border: 0; border-top: 1px solid var(--line); margin-block: 1.5em; }
    a { color: var(--accent); text-decoration: underline; text-underline-offset: .17em; }
    a.channel-ref, a.message-ref { text-decoration: none; }
    .preview-link { color: var(--accent); text-decoration: underline; text-underline-offset: .15em; }
    img { display: inline-block; }
    .emoji { height: 1.4em; vertical-align: -.3em; }
    ul, ol { padding-inline-start: 1.6em; }
    ul { list-style: disc; }
    ol { list-style: decimal; }
    li > :is(ul, ol) { margin-block: .2em; }
    li:has(> input:first-child) { list-style: none; }
    li > input { margin-inline: -1.45em .3em; accent-color: var(--accent); }
    blockquote { padding-inline-start: 1em; border-inline-start: 3px solid var(--line); color: var(--muted); }
    /* Tables: no boxes. Names are bold, heads are quiet, and a thin line keeps rows apart. */
    .table { container-type: inline-size; font-size: 13.5px; line-height: 1.45; }
    table { width: 100%; border-collapse: collapse; }
    th, td { padding: 9px 20px 9px 0; text-align: start; vertical-align: top; overflow-wrap: normal; text-wrap: pretty; }
    :is(th, td):last-child { padding-inline-end: 0; }
    th { padding-block: 0 6px; color: var(--muted); font-size: 12px; font-weight: 540; line-height: 1.3; vertical-align: bottom; }
    td { border-top: 1px solid var(--line); }
    td:first-child { font-weight: 620; }
    td small { display: block; color: var(--muted); font-size: 12px; line-height: 1.35; }
    .records .short { white-space: nowrap; }
    .records:not(.stacked) .verdict { font-weight: 600; }
    .records .pick td:not(:first-child, .verdict) strong { font-weight: inherit; }
    .records .pick :is(td:first-child, .verdict) { color: var(--accent); }
    .stacked thead { display: none; }
    .stacked :is(table, tbody) { display: block; }
    .stacked tr { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(146px, 45%), 1fr)); gap: 8px 18px; padding: 13px 0 14px; border-top: 1px solid var(--line); }
    .stacked tr:first-child { border-top: 0; padding-top: 4px; }
    .stacked td { display: block; padding: 0; border: 0; font-weight: 450; }
    .stacked td:first-child { grid-column: 1 / -1; font-size: 15px; font-weight: 640; line-height: 1.3; letter-spacing: -.012em; }
    .stacked td:first-child[data-unit]::after { content: " " attr(data-unit); }
    .stacked td:not(:first-child, .verdict)::before { content: attr(data-label); display: block; color: var(--muted); font-size: 11.5px; line-height: 1.35; }
    .stacked .verdict { grid-column: 1 / -1; order: -1; margin-top: -7px; color: var(--dim); }
    .stacked td:first-child { order: -2; }
    .stacked td.long { grid-column: 1 / -1; }
    .stacked td.empty { display: none; }
    /* Choices beside each other. The one to take stands on a light ground, and the rest passes through to both edges. */
    .choices { overflow-x: auto; scrollbar-width: none; overscroll-behavior-x: contain; margin-inline: calc(-1 * var(--gutter-start, 0px)) calc(-1 * var(--gutter-end, 0px)); }
    .choices table { width: calc(100% - var(--gutter-start, 0px) - var(--gutter-end, 0px)); margin-inline: var(--gutter-start, 0px) var(--gutter-end, 0px); }
    .choices :is(th, td) { padding-inline: 12px; }
    .choices :is(th, td):first-child { padding-inline-start: 0; }
    .choices th { color: var(--ink); font-size: 13.5px; font-weight: 640; padding-block: 9px; }
    .choices td:first-child { color: var(--muted); font-size: 12.5px; font-weight: 500; }
    .choices td { font-variant-numeric: tabular-nums; }
    .choices .pick { background: var(--accent-soft); }
    .choices th.pick { color: var(--accent); }
    .choices .total td { font-size: 15px; font-weight: 650; }
    .choices .total td:first-child { color: var(--ink); font-size: 13.5px; }
    /* What something costs: the longest bar is the largest part. */
    .bill { max-width: 640px; font-size: 14px; line-height: 1.4; }
    .bill > div { position: relative; display: flex; align-items: baseline; justify-content: space-between; gap: 20px; padding: 9px 0 10px; }
    .bill .names { padding: 0 0 5px; color: var(--muted); font-size: 12px; font-weight: 540; }
    .bill > div::before, .bill > div::after { content: ""; position: absolute; inset: auto 0 0; height: 3px; background: var(--soft); }
    .bill > div::after { width: calc(var(--share, 0) * 100%); background: var(--accent); }
    .bill b { flex: none; font-weight: 600; font-variant-numeric: tabular-nums; text-align: end; }
    .bill small { display: block; color: var(--muted); font-weight: 450; }
    .bill .total { padding-top: 11px; font-size: 17px; font-weight: 650; letter-spacing: -.015em; }
    .bill :is(.names, .total)::before, .bill :is(.names, .total)::after { display: none; }
    .bill .total b { font-weight: 680; }
    .terms { display: grid; grid-template-columns: fit-content(9em) minmax(0, 1fr); gap: 7px 20px; }
    .terms dt { color: var(--muted); font-weight: 560; }
    .terms dd { margin: 0; }
    code { font: .9em/1.55 var(--mono); }
    code:not(pre > code) { padding: .12em .3em; background: var(--soft); border-radius: 4px; }
    /* Each number takes the room it needs, so none of them breaks. */
    .numbers { display: flex; flex-wrap: wrap; gap: 14px 34px; margin: 1.2em 0; }
    .numbers > div { display: flex; flex-direction: column; }
    .numbers b { font-size: 22px; font-weight: 650; line-height: 1.25; letter-spacing: -.025em; font-variant-numeric: tabular-nums; }
    .numbers.wordy b { font-size: 16px; letter-spacing: -.015em; }
    .numbers span { color: var(--muted); font-size: 12.5px; }
    .numbers b span { color: inherit; font-size: inherit; }
    .callout { margin-block: 1em; padding: 11px 14px 12px 42px; background: var(--soft); position: relative; font-size: 14px; line-height: 1.5; }
    .callout::before { content: ""; position: absolute; top: 13px; left: 14px; width: 17px; height: 17px; background: var(--muted); mask: var(--mark) center / contain no-repeat; --mark: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Ccircle cx='12' cy='12' r='10'/%3E%3Cpath d='M12 16v-4M12 8h.01'/%3E%3C/svg%3E"); }
    .callout + .callout { margin-top: calc(-1em + 2px); }
    .callout strong:first-child { display: block; }
    .callout > div > :first-child { margin-top: 0; }
    .callout > div > :last-child { margin-bottom: 0; }
    .callout > div:only-child > p:only-child > strong:first-child { display: inline; }
    .callout:is(.important, .warning, .caution) { background: var(--warning-bg); }
    .callout:is(.important, .warning, .caution)::before { background: var(--warn); --mark: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m21.7 18-8-14a2 2 0 0 0-3.5 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.7-3M12 9v4M12 17h.01'/%3E%3C/svg%3E"); }
    .callout summary { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin: -11px -14px -12px -42px; padding: 11px 14px 12px 42px; font-weight: 600; cursor: pointer; list-style: none; }
    .callout[open] summary { margin-bottom: 0; padding-bottom: 6px; }
    .callout summary::-webkit-details-marker { display: none; }
    .callout summary::after { content: ""; flex: none; width: 7px; height: 7px; margin-inline-end: 4px; border: solid var(--muted); border-width: 0 1.6px 1.6px 0; rotate: 45deg; transition: rotate 160ms var(--ease-out-fast); }
    .callout summary:hover { color: var(--accent); }
    .callout[open] > summary::after { rotate: 225deg; }
    .callout[open] > div { animation: reveal 150ms var(--ease-out-fast); }
    .code-block { position: relative; background: var(--soft); border: 1px solid var(--line); border-radius: 8px; }
    pre { margin: 0; overflow-x: auto; padding: .85em 5em .85em 1em; }
    .code-block > button {
      position: absolute; top: 6px; right: 6px; padding: 3px 8px; cursor: pointer;
      font-size: 12px; background: var(--surface); color: var(--muted);
      border: 1px solid var(--line); border-radius: 5px;
    }
    .code-block > button:hover { color: var(--accent); }
  }
  .article :global {
    h1 { font-size: 30px; letter-spacing: -.035em; }
    h2 { font-size: 24px; margin: 0; font-weight: 680; letter-spacing: -.03em; line-height: 1.18; text-wrap: balance; }
    h3 { font-size: 17px; }
    p, blockquote, .code-block { margin-block: .8em; }
    .table, .bill, .terms, .callout { margin-block: 14px; }
    .callout + .callout { margin-top: -12px; }
    ul { padding-inline-start: 1.15em; }
    li::marker { color: var(--accent); }
    & > :first-child { margin-top: 0; }
    & > :last-child { margin-bottom: 0; }
    li + li { margin-top: .28em; }
  }
  .preview {
    font-size: 13px;
    line-height: 1.45;
    color: var(--dim);
  }
  .preview :global {
    p, ul, ol, blockquote, pre, table, .table, h1, h2, h3, h4, h5, h6 { margin-block: 0; }
    h1, h2, h3, h4, h5, h6 { font-size: 1em; font-weight: 640; color: var(--ink); line-height: 1.45; }
    ul, ol { padding-inline-start: 1.25em; }
    blockquote { padding-inline-start: .7em; border-inline-start-width: 2px; }
    pre { padding: 0 .45em; background: var(--soft); border-radius: 5px; font-size: .88em; line-height: 1.45; overflow: hidden; white-space: pre-wrap; }
    code { line-height: 1.2; }
    hr { margin-block: .25em; }
    strong, b { color: var(--ink); }
    .emoji { height: 1.2em; vertical-align: -.2em; }
    .mention, .channel-ref, .message-ref { line-height: 1.22; vertical-align: -.12em; }
  }
</style>
