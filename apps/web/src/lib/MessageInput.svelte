<script lang="ts">
  import { mount, onDestroy, unmount, untrack } from "svelte";
  import { mentionRanges, type Member } from "@repo/shared";
  import Mention from "./Mention.svelte";
  import type { Room } from "./room.svelte.ts";

  let { room, text = $bindable(), keydown, changed, attach }: {
    room: Room;
    text: string;
    keydown: (event: KeyboardEvent) => void;
    changed: (position: number, afterTag: boolean) => void;
    attach: (files: File[]) => void;
  } = $props();

  let editor: HTMLDivElement;
  let composing = $state(false);
  let saved = { start: text.length, end: text.length };
  let typingAt: number | undefined;
  const chips = new Map<HTMLElement, { member: Member; component: ReturnType<typeof Mention> }>();

  // The browser edits plain text. Only our non-editable chips have a different wire value.
  function read(node: Node): string {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? "";
    if (node instanceof HTMLElement && node.dataset.tag) return node.dataset.tag;
    let value = "";
    for (const child of node.childNodes) {
      if (child.nodeName === "BR") {
        if (child.nextSibling) value += "\n";
      } else {
        if (child.previousSibling && child.nodeName === "DIV") value += "\n";
        value += read(child);
      }
    }
    return value;
  }

  export function selection() {
    const sel = window.getSelection();
    if (!sel?.rangeCount) return saved;
    const range = sel.getRangeAt(0);
    if (!editor.contains(range.commonAncestorContainer)) return saved;
    const before = document.createRange();
    before.selectNodeContents(editor);
    before.setEnd(range.startContainer, range.startOffset);
    const start = read(before.cloneContents()).length;
    const end = range.collapsed ? start : start + read(range.cloneContents()).length;
    saved = { start, end };
    return saved;
  }

  function point(at: number): [Node, number] {
    for (const [index, child] of [...editor.childNodes].entries()) {
      const size = read(child).length;
      if (at <= size) return child.nodeType === Node.TEXT_NODE ? [child, at] : [editor, index + Number(at > 0)];
      at -= size;
    }
    return [editor, editor.childNodes.length];
  }

  export function focus(start = text.length, end = start) {
    editor.focus();
    const [a, i] = point(start);
    const [b, j] = point(end);
    window.getSelection()?.setBaseAndExtent(a, i, b, j);
    saved = { start, end };
    if (start === text.length) editor.scrollTop = editor.scrollHeight;
  }

  function clearChips() {
    for (const { component } of chips.values()) void unmount(component);
    chips.clear();
  }
  onDestroy(clearChips);

  function sync(value: string, members: Member[]) {
    const native = read(editor) === value;
    const mentions = mentionRanges(value).flatMap(({ start, end, handle }) => {
      const member = members.find(m => m.handle === handle);
      return member && end !== typingAt ? [{ start, end, member }] : [];
    });
    // Only redraw for a new chip or an external draft. Preserve the browser's selection and IME.
    const nodes = [...chips.keys()];
    if (native && mentions.length === nodes.length && mentions.every(({ member, start, end }, i) =>
      editor.contains(nodes[i]) && chips.get(nodes[i])?.member === member &&
      nodes[i].dataset.tag === value.slice(start, end)
    )) return;

    const restore = native && document.activeElement === editor ? selection() : undefined;
    clearChips();
    const content = document.createDocumentFragment();
    let offset = 0;
    for (const { start, end, member } of mentions) {
      const target = document.createElement("span");
      target.contentEditable = "false";
      target.dataset.tag = value.slice(start, end);
      chips.set(target, { member, component: mount(Mention, { target, props: { room, member } }) });
      content.append(value.slice(offset, start), target);
      offset = end;
    }
    content.append(value.slice(offset));
    editor.replaceChildren(content);
    if (restore) focus(restore.start, restore.end);
    else saved = { start: value.length, end: value.length };
  }

  $effect(() => {
    if (composing) return;
    const value = text;
    const members = room.members;
    untrack(() => {
      if (value !== read(editor)) {
        past.length = future.length = 0;
        typingAt = undefined;
      }
      sync(value, members);
    });
  });

  // Replacing a typed handle with a chip detaches the nodes in native undo history.
  // Keep a short plain-text history so undo also crosses mention, cut and emoji edits.
  function snapshot() {
    return { text, ...selection(), typingAt };
  }
  type Draft = ReturnType<typeof snapshot>;
  const past: Draft[] = [];
  const future: Draft[] = [];
  let lastTyped = 0;

  function record(kind = "") {
    const state = snapshot();
    const now = performance.now();
    if (kind !== "insertText" || !lastTyped || now - lastTyped > 900 || state.start !== typingAt || state.start !== state.end) {
      past.push(state);
      if (past.length > 100) past.shift();
    }
    lastTyped = kind === "insertText" ? now : 0;
    future.length = 0;
  }
  function apply(draft: Draft) {
    text = draft.text;
    typingAt = draft.typingAt;
    sync(text, room.members);
    focus(draft.start, draft.end);
    moved();
  }
  export function insert(value: string, range = selection()) {
    record();
    const at = range.start + value.length;
    apply({ text: text.slice(0, range.start) + value + text.slice(range.end), start: at, end: at, typingAt: undefined });
  }
  function undo(event: Event, redo: boolean) {
    event.preventDefault();
    const draft = (redo ? future : past).pop();
    if (!draft) return;
    (redo ? past : future).push(snapshot());
    lastTyped = 0;
    apply(draft);
  }
  function before(event: InputEvent) {
    if (event.inputType === "historyUndo" || event.inputType === "historyRedo")
      undo(event, event.inputType === "historyRedo");
    else if (!composing) record(event.inputType);
  }
  function moved() {
    const { start } = selection();
    const sel = window.getSelection();
    let prior = sel?.anchorNode === editor ? editor.childNodes[sel.anchorOffset-1]
      : sel?.anchorOffset === 0 ? sel.anchorNode?.previousSibling : null;
    while (prior?.nodeType === Node.TEXT_NODE && !prior.textContent) prior = prior.previousSibling;
    changed(start, prior instanceof HTMLElement && chips.has(prior));
  }
  function input(event?: Event) {
    if (composing) return;
    text = read(editor);
    // A complete handle may still be the prefix of a longer one.
    typingAt = event instanceof InputEvent && event.inputType === "insertText" ? selection().start : undefined;
    moved();
  }

  function copy(event: ClipboardEvent) {
    if (!event.clipboardData) return;
    const { start, end } = selection();
    if (start === end) return;
    event.preventDefault();
    event.clipboardData.setData("text/plain", text.slice(start, end));
    if (event.type === "cut") insert("", { start, end });
  }
</script>

<div bind:this={editor} role="textbox" aria-label="Message" aria-multiline="true" tabindex="0"
  contenteditable="plaintext-only" class:empty={!text} data-placeholder={`Message #${room.channel.name}`}
  onkeydown={e=>{
    if ((e.metaKey||e.ctrlKey)&&!e.isComposing&&e.key.toLowerCase()==="z") undo(e,e.shiftKey);
    else if (e.ctrlKey&&!e.isComposing&&e.key.toLowerCase()==="y") undo(e,true);
    else keydown(e);
  }}
  onbeforeinput={before} oninput={input} onclick={moved}
  onkeyup={e=>{if(["ArrowLeft","ArrowRight","End","Home"].includes(e.key))moved();}}
  oncompositionstart={()=>{record();composing=true;}} oncompositionend={()=>{composing=false;input();}}
  oncopy={copy} oncut={copy}
  onpaste={e=>{const files=e.clipboardData?.files;if(files?.length){e.preventDefault();attach([...files]);}}}
></div>

<style>
  div {
    display:block; width:100%; outline:0; padding:0 5px; overflow-y:auto; max-height:min(210px,32dvh);
    min-height:1.52em; font-size:14px; line-height:1.52; white-space:pre-wrap; overflow-wrap:anywhere;
  }
  .empty::before { content:attr(data-placeholder); position:absolute; pointer-events:none; color:var(--muted); }
  div :global([data-tag]) { display:inline-block; max-width:100%; vertical-align:baseline; cursor:default; }
  div :global([data-tag] .mention) { pointer-events:none; }
  @media(max-width:760px) { div { font-size:16px; } }
</style>
