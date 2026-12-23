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
  .article { font-size: 15px; line-height: 1.72; max-width: 74ch; margin-inline: auto; }
  .rich :global {
    & > :first-child { margin-top: 0; }
    & > :last-child { margin-bottom: 0; }
    p, ul, ol, blockquote, table, .code-block { margin-block: .65em; }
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
    table { display: block; overflow-x: auto; border-collapse: collapse; font-size: .93em; }
    th, td { border: 1px solid var(--line); padding: .45em .8em; overflow-wrap: normal; }
    th { background: var(--soft); }
    th:not([align]) { text-align: start; }
    code { font: .9em/1.55 var(--mono); }
    code:not(pre > code) { padding: .12em .3em; background: var(--soft); border-radius: 4px; }
    /* Hairlines between the numbers are the ground showing through, wherever the row wraps. */
    .numbers { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(132px, 30%), 1fr)); gap: 1px; margin-block: 1em; background: var(--line); border-block: 1px solid var(--line); }
    /* Four stay in even rows: beside each other or two by two. */
    .numbers:has(> :nth-child(4):last-child) { grid-template-columns: repeat(auto-fit, minmax(max(120px, min(40%, (540px - 100%) * 999)), 1fr)); }
    .numbers > div { display: flex; flex-direction: column; padding: 11px 14px 12px; background: var(--surface); }
    .numbers > div:first-child { padding-inline-start: 0; }
    .numbers b { font-size: 1.5em; font-weight: 640; line-height: 1.25; letter-spacing: -.025em; font-variant-numeric: tabular-nums; }
    .numbers span { color: var(--muted); font-size: 12px; }
    .numbers b span { color: inherit; font-size: inherit; }
    .callout { margin-block: 1em; padding-block: 11px; border-block: 1px solid var(--line); }
    .callout + .callout { margin-top: -1em; border-top: 0; }
    .callout strong:first-child { display: block; }
    .callout > div > :first-child { margin-top: 0; }
    .callout > div > :last-child { margin-bottom: 0; }
    .callout:is(.important, .warning, .caution) { padding-inline-start: 14px; border-block: 0; border-inline-start: 2px solid var(--warn); }
    .callout:is(.important, .warning, .caution) > :first-child { color: var(--warn); }
    .callout:is(.important, .warning, .caution) > div:only-child { color: inherit; }
    .callout summary { display: flex; align-items: center; justify-content: space-between; gap: 12px; font-weight: 600; cursor: pointer; list-style: none; }
    .callout summary::-webkit-details-marker { display: none; }
    .callout summary::after { content: ""; width: 7px; height: 7px; margin-inline-end: 4px; border: solid var(--muted); border-width: 0 1.6px 1.6px 0; rotate: 45deg; transition: rotate 160ms var(--ease-out-fast); }
    .callout[open] > summary::after { rotate: 225deg; }
    .callout[open] > div { padding-top: 6px; animation: reveal 150ms var(--ease-out-fast); }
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
    h1 { font-size: 2em; letter-spacing: -.035em; }
    h2 { font-size: 1.48em; margin-top: 1.8em; }
    h3 { font-size: 1.18em; }
    p, blockquote, table, .code-block { margin-block: 1em; }
    li + li { margin-top: .32em; }
  }
  .preview {
    font-size: 13px;
    line-height: 1.45;
    color: var(--dim);
  }
  .preview :global {
    p, ul, ol, blockquote, pre, table, h1, h2, h3, h4, h5, h6 { margin-block: 0; }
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
