<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { mount, unmount } from "svelte";
  import { markdown } from "#lib/markdown.ts";
  import Mention from "./Mention.svelte";
  import type { Room } from "./room.svelte.ts";

  let {
    text,
    room,
    article = false,
    inline = false,
  }: {
    text: string;
    room: Room;
    article?: boolean;
    inline?: boolean;
  } = $props();

  // An edit to a quote or reaction can replace the message without changing its body.
  const body = $derived(text);
  function render(content: HTMLElement) {
    const mentions: ReturnType<typeof Mention>[] = [];
    const fragment = markdown(
      body,
      room,
      member => {
        const target = document.createElement("span");
        mentions.push(mount(Mention, { target, props: { room, member } }));
        return target;
      },
      article,
      inline,
    );
    content.replaceChildren(fragment);
    return () => {
      for (const component of mentions) void unmount(component);
    };
  }
</script>

{#if inline}
  <span {@attach render} {@attach feedback(undefined, () => ({ inline }))}></span>
{:else}
  <div class="rich" class:article {@attach render} {@attach feedback(undefined, () => ({ inline, article }))}></div>
{/if}

<style>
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
    img { display: inline-block; }
    .emoji { height: 1.4em; vertical-align: -.3em; }
    ul, ol { padding-inline-start: 1.6em; }
    ul { list-style: disc; }
    ol { list-style: decimal; }
    li > :is(ul, ol) { margin-block: .2em; }
    li:has(> input:first-child) { list-style: none; }
    input { margin-inline: -1.45em .3em; accent-color: var(--accent); }
    blockquote { padding-inline-start: 1em; border-inline-start: 3px solid var(--line); color: var(--muted); }
    table { display: block; overflow-x: auto; border-collapse: collapse; font-size: .93em; }
    th, td { border: 1px solid var(--line); padding: .45em .8em; overflow-wrap: normal; }
    th { background: var(--soft); }
    th:not([align]) { text-align: start; }
    code { font: .9em/1.55 var(--mono); }
    code:not(pre > code) { padding: .12em .3em; background: var(--soft); border-radius: 4px; }
    .code-block { position: relative; background: var(--soft); border: 1px solid var(--line); border-radius: 8px; }
    pre { margin: 0; overflow-x: auto; padding: .85em 5em .85em 1em; }
    button {
      position: absolute; top: 6px; right: 6px; padding: 3px 8px; cursor: pointer;
      font-size: 12px; background: var(--surface); color: var(--muted);
      border: 1px solid var(--line); border-radius: 5px;
    }
    button:hover { color: var(--accent); }
  }
  .article :global {
    h1 { font-size: 2em; letter-spacing: -.035em; }
    h2 { font-size: 1.48em; margin-top: 1.8em; }
    h3 { font-size: 1.18em; }
    p, blockquote, table, .code-block { margin-block: 1em; }
    li + li { margin-top: .32em; }
  }
</style>
