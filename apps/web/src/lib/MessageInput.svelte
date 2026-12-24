<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { mount, onDestroy, onMount, unmount, untrack } from "svelte";
  import {
    hasHandle,
    inlineRanges,
    messageLinkRanges,
    spaceSlugs,
    type Channel,
    type Emoji,
    type Member,
  } from "@repo/shared";
  import { completedEmojiAt, customEmojiRanges } from "@repo/shared/emoji";
  import { useActive, whenActive } from "./activity.svelte.ts";
  import ChannelRef from "./ChannelRef.svelte";
  import Mention from "./Mention.svelte";
  import MessageRef from "./MessageRef.svelte";
  import type { Room } from "./room.svelte.ts";

  let {
    room,
    text = $bindable(),
    enabled = true,
    channelName,
    keydown,
    changed,
    typed,
    attach,
    listId,
    activeIndex,
    placeholder,
    autofocus = true,
    handleFirstTab = true,
    compact = false,
  }: {
    room: Room;
    text: string;
    enabled?: boolean;
    channelName?: string;
    keydown: (event: KeyboardEvent) => void;
    changed: (position: number, dismiss: boolean) => void;
    typed?: () => void;
    attach: (files: File[]) => void;
    listId?: string;
    activeIndex: number;
    placeholder?: string;
    autofocus?: boolean;
    handleFirstTab?: boolean;
    compact?: boolean;
  } = $props();
  const scopeActive = useActive();
  const isActive = $derived(scopeActive() && enabled);

  let editor: HTMLDivElement;
  let composing = $state(false);
  let saved = { start: text.length, end: text.length };
  let typingAt: number | undefined;
  type ChipComponent = ReturnType<typeof Mention> | ReturnType<typeof ChannelRef> | ReturnType<typeof MessageRef>;
  const chips = new Map<HTMLElement, { key: string; component?: ChipComponent }>();

  // The browser edits plain text. Only our non-editable chips have a different wire value.
  function read(node: Node, positions?: Map<Node, number>, at = 0): string {
    positions?.set(node, at);
    if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? "";
    if (node.nodeName === "BR") return node.nextSibling ? "\n" : "";
    if (node instanceof HTMLElement && node.dataset.tag) return node.dataset.tag;
    let value = "";
    for (const child of node.childNodes) {
      if (child.previousSibling && child.nodeName === "DIV") value += "\n";
      value += read(child, positions, at + value.length);
    }
    return value;
  }

  function editorRange() {
    const sel = window.getSelection();
    if (!sel?.rangeCount) return;
    const range = sel.getRangeAt(0);
    if (editor.contains(range.commonAncestorContainer)) return range;
  }

  function offsets(range: Range, positions = new Map<Node, number>()) {
    // Cloning the prefix makes a line break at the cursor look like the
    // browser's trailing placeholder <br>. Measure against the live siblings.
    read(editor, positions);
    function at(node: Node, index: number) {
      const start = positions.get(node) ?? 0;
      if (node.nodeType === Node.TEXT_NODE) return start + index;
      const last = node.childNodes[index - 1];
      return last ? (positions.get(last) ?? start) + read(last).length : start;
    }
    const start = at(range.startContainer, range.startOffset);
    return { start, end: range.collapsed ? start : at(range.endContainer, range.endOffset) };
  }
  export function selection() {
    const range = editorRange();
    return range ? offsets(range) : saved;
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
    editor.focus({ preventScroll: true });
    if (document.activeElement !== editor) return;
    const [a, i] = point(start);
    const [b, j] = point(end);
    window.getSelection()?.setBaseAndExtent(a, i, b, j);
    saved = { start, end };
    if (start === text.length) editor.scrollTop = editor.scrollHeight;
  }

  function clearChips() {
    for (const { component } of chips.values()) {
      if (component) void unmount(component);
    }
    chips.clear();
  }
  onDestroy(clearChips);

  function sync(value: string, members: Member[], channels: Channel[], emoji: Emoji[], slugs: readonly string[]) {
    const positions = new Map<Node, number>();
    const native = read(editor, positions) === value;
    type ChipSpec = { start: number; end: number; key: string; render: (target: HTMLElement) => ChipComponent | undefined };
    const found: ChipSpec[] = [];
    for (const ref of inlineRanges(value)) {
      if (ref.end === typingAt) continue;
      if (ref.kind === "mention") {
        const member = members.find(m => hasHandle(m, ref.handle));
        if (member) {
          found.push({
            start: ref.start,
            end: ref.end,
            key: `m:${member.id}:${member.name}:${member.avatar ?? ""}`,
            render: target => mount(Mention, { target, props: { room, member } }),
          });
        }
      } else {
        const channel = channels.find(c => !c.dm && c.name === ref.channel);
        if (channel) {
          found.push({
            start: ref.start,
            end: ref.end,
            key: `c:${channel.id}:${channel.name}`,
            render: target => mount(ChannelRef, { target, props: { room, channel, interactive: false } }),
          });
        }
      }
    }
    if (emoji.length) {
      for (const ref of customEmojiRanges(value, room.emojiMap)) {
        found.push({
          start: ref.start,
          end: ref.end,
          key: `e:${ref.emoji.name}:${ref.emoji.key}`,
          render: target => {
            const img = document.createElement("img");
            img.className = "composer-emoji";
            img.src = room.fileUrl(ref.emoji.key);
            img.alt = img.title = `:${ref.emoji.name}:`;
            target.append(img);
            return undefined;
          },
        });
      }
    }
    if (slugs.length) {
      for (const item of messageLinkRanges(value, location.origin, slugs)) {
        if (item.end === typingAt) continue;
        found.push({
          start: item.start,
          end: item.end,
          key: `r:${item.link.seq}:${item.link.thread ?? ""}`,
          render: target => mount(MessageRef, { target, props: { room, link: item.link, interactive: false, compact: true } }),
        });
      }
    }
    found.sort((a, b) => a.start - b.start);
    const items: ChipSpec[] = [];
    let lastEnd = 0;
    for (const spec of found) {
      if (spec.start < lastEnd) continue;
      items.push(spec);
      lastEnd = spec.end;
    }

    // Only redraw for a new chip, non-canonical browser wrapper (e.g. <div>), or external draft.
    const flat = [...editor.childNodes].every(
      n => n.nodeType === Node.TEXT_NODE || n.nodeName === "BR" || (n instanceof HTMLElement && chips.has(n)),
    );
    const nodes = [...chips.keys()];
    if (flat && native && items.length === nodes.length && items.every(({ key, start, end }, i) =>
      positions.get(nodes[i]) === start && chips.get(nodes[i])?.key === key &&
      nodes[i].dataset.tag === value.slice(start, end)
    )) return;

    const range = native && document.activeElement === editor ? editorRange() : undefined;
    const restore = range && offsets(range);
    clearChips();
    const content = document.createDocumentFragment();
    let offset = 0;
    for (const { start, end, key, render } of items) {
      const target = document.createElement("span");
      target.contentEditable = "false";
      target.dataset.tag = value.slice(start, end);
      chips.set(target, { key, component: render(target) });
      content.append(value.slice(offset, start), target);
      offset = end;
    }
    content.append(value.slice(offset));
    // Without a placeholder the browser puts the caret before a final newline.
    if (value.endsWith("\n")) content.append(document.createElement("br"));
    editor.replaceChildren(content);
    if (restore) {
      focus(restore.start, restore.end);
      moved(restore);
    } else if (!native) saved = { start: value.length, end: value.length };
  }

  $effect(() => {
    if (composing) return;
    const value = text;
    const members = room.members;
    const channels = room.channels;
    const emoji = room.emoji;
    const slugs = spaceSlugs(room.space);
    untrack(() => {
      if (value !== read(editor)) {
        past.length = future.length = 0;
        typingAt = undefined;
      }
      sync(value, members, channels, emoji, slugs);
    });
  });

  // Each channel mounts its own editor. Place the caret after the restored draft.
  onMount(() => {
    if (autofocus && isActive) focus();
  });

  let wasActive = untrack(() => isActive);
  $effect(() => {
    if (isActive && !wasActive && autofocus && editor) {
      focus(saved.start, saved.end);
    }
    wasActive = isActive;
  });

  function firstTab(event: KeyboardEvent) {
    if (!handleFirstTab || event.key !== "Tab" || event.target !== document.body || event.defaultPrevented ||
        event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return;
    focus();
    if (document.activeElement === editor) event.preventDefault();
  }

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
    sync(text, room.members, room.channels, room.emoji, spaceSlugs(room.space));
    focus(draft.start, draft.end);
    moved(selection());
    typed?.();
  }
  export function finishComposition() {
    // The picker keeps focus on the editor. Commit the IME before replacing its text nodes.
    if (composing) editor.blur();
  }
  export function insert(value: string, range = selection()) {
    finishComposition();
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
  // Native deletion can skip a leading non-editable chip or take the preceding newline with it.
  function mentionDeletion(backward: boolean) {
    const range = editorRange();
    if (!range) return;
    const positions = new Map<Node, number>();
    const selection = offsets(range, positions);
    for (const chip of chips.keys()) {
      const start = positions.get(chip);
      if (start === undefined) continue;
      const end = start + chip.dataset.tag!.length;
      if (range.collapsed) {
        if (selection.start === (backward ? end : start)) return { start, end };
      } else if (selection.start < end && selection.end > start) return selection;
    }
  }
  function before(event: InputEvent) {
    if (composing || event.isComposing) return;
    if (event.inputType === "historyUndo" || event.inputType === "historyRedo")
      return undo(event, event.inputType === "historyRedo");
    const backward = event.inputType === "deleteContentBackward";
    if (chips.size && event.cancelable && (backward || event.inputType === "deleteContentForward")) {
      const range = mentionDeletion(backward);
      if (range) {
        event.preventDefault();
        return insert("", range);
      }
    }
    record(event.inputType);
  }
  function selectionChanged() {
    if (document.activeElement !== editor) return;
    const next = selection();
    // The delayed selectionchange after input must not reset a keyboard picker choice.
    if (next.start !== saved.start || next.end !== saved.end) moved(next);
  }
  whenActive(document, "selectionchange", selectionChanged, { when: () => enabled });
  whenActive(document, "keydown", firstTab, { when: () => enabled && handleFirstTab });
  function moved(next: typeof saved) {
    saved = next;
    const sel = window.getSelection();
    let prior = sel?.anchorNode === editor ? editor.childNodes[sel.anchorOffset-1]
      : sel?.anchorOffset === 0 ? sel.anchorNode?.previousSibling : null;
    while (prior?.nodeType === Node.TEXT_NODE && !prior.textContent) prior = prior.previousSibling;
    changed(next.start, next.start !== next.end || (prior instanceof HTMLElement && chips.has(prior)));
  }
  function input(event?: Event) {
    text = read(editor);
    const next = selection();
    // Typing the closing `:` of a standard Slack shortcode replaces it inline, with Undo restoring `:slug:`.
    if (
      !composing &&
      event instanceof InputEvent &&
      event.inputType === "insertText" &&
      event.data === ":" &&
      next.start === next.end
    ) {
      const completed = completedEmojiAt(text, next.start, room.emojiMap);
      if (completed) {
        past.push({ text, start: next.start, end: next.end, typingAt: undefined });
        if (past.length > 100) past.shift();
        lastTyped = 0;
        future.length = 0;
        const at = completed.start + completed.emoji.length;
        apply({
          text: text.slice(0, completed.start) + completed.emoji + text.slice(completed.end),
          start: at,
          end: at,
          typingAt: undefined,
        });
        return;
      }
    }
    // Multiline insertions can leave the final caret below the capped editor.
    if (!composing && next.start === text.length) editor.scrollTop = editor.scrollHeight;
    // A complete handle may still be the prefix of a longer one.
    typingAt = composing || (event instanceof InputEvent && event.inputType === "insertText") ? next.start : undefined;
    moved(next);
    typed?.();
  }

  function copy(event: ClipboardEvent) {
    const range = editorRange();
    if (!event.clipboardData || !range || range.collapsed) return;
    const { start, end } = offsets(range);
    event.preventDefault();
    event.clipboardData.setData("text/plain", text.slice(start, end));
    if (event.type === "cut") insert("", { start, end });
  }
  function drag(event: DragEvent) {
    // Native drag serializes a chip as its display name, losing the handle.
    const range = editorRange();
    for (const chip of chips.keys()) {
      if (chip.contains(event.target as Node) || range?.intersectsNode(chip)) {
        event.preventDefault();
        return;
      }
    }
  }
</script>

<div bind:this={editor} role="textbox" aria-label={placeholder ?? "Message"} aria-multiline="true" tabindex="0"
  {@attach feedback(undefined, () => ({ mentions: chips.size, suggestionsOpen: !!listId, compact }))}
  aria-autocomplete="list" aria-controls={listId} aria-activedescendant={listId ? `${listId}-${activeIndex}` : undefined}
  contenteditable="plaintext-only" class:empty={!text} class:compact aria-placeholder={placeholder ?? (channelName ? `Message #${channelName}` : "Message")}
  onkeydown={e=>{
    if (composing || e.isComposing) return;
    if ((e.metaKey||e.ctrlKey)&&!e.altKey&&e.key.toLowerCase()==="z") undo(e,e.shiftKey);
    else if (e.ctrlKey&&!e.altKey&&e.key.toLowerCase()==="y") undo(e,true);
    else keydown(e);
  }}
  onbeforeinput={before} oninput={input} ondragstart={drag}
  oncompositionstart={()=>{record();composing=true;}} oncompositionend={()=>{composing=false;input();}}
  oncopy={copy} oncut={copy}
  onpaste={e=>{const files=e.clipboardData?.files;if(files?.length){e.preventDefault();attach([...files]);}}}
></div>

<style>
  div {
    position:relative; flex:1; min-width:0; outline:0; padding:6px 5px; overflow-y:auto; max-height:min(210px,32dvh);
    min-height:calc(1.52em + 12px); font-size:14px; line-height:1.52; white-space:pre-wrap; overflow-wrap:anywhere;
  }
  .empty::before { content:attr(aria-placeholder); position:absolute; inset-inline:5px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; pointer-events:none; color:var(--muted); }
  div :global([data-tag]) { display:inline-block; max-width:100%; vertical-align:baseline; cursor:default; }
  div :global([data-tag] :is(.mention, .channel-ref, .message-ref, .composer-emoji)) { pointer-events:none; }
  div :global(.composer-emoji) { display:inline-block; width:1.35em; height:1.35em; object-fit:contain; vertical-align:-.28em; }
  div.compact { padding:4px 5px; min-height:calc(1.45em + 8px); font-size:13.5px; line-height:1.45; max-height:min(160px,24dvh); }
  @media(max-width:760px) {
    div, div.compact { font-size:16px; max-height:min(210px,var(--visible-height,100dvh) * .4); }
    div:not(.compact) { padding:7px 5px; min-height:calc(1.52em + 14px); }
  }
</style>
