import { findUnits, followedByMeridiem, matchLeadingUnitEquivalent } from "@repo/shared";
import { mount, unmount } from "svelte";
import { followingInlineText } from "../lib/inlineText.ts";
import UnitValue from "../lib/UnitValue.svelte";
import type { FrameRoom } from "./room.svelte.ts";

const skip = "script,style,noscript,template,code,pre,textarea,input,select,option,svg,math,speakeasy-items,[contenteditable],[data-no-units]";

function texts(root: Node) {
  if (root.nodeType === Node.TEXT_NODE) return [root as Text];
  if (root.nodeType !== Node.ELEMENT_NODE) return [];
  const found: Text[] = [], walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) found.push(walker.currentNode as Text);
  return found;
}

/** Turns prices, distances and temperatures into values that follow the reader's units, like in a message. */
function convert(root: Node, room: FrameRoom) {
  for (const node of texts(root)) {
    const parent = node.parentElement;
    if (!parent || !/\d/.test(node.data) || parent.closest(skip)) continue;
    const link = parent.closest("a");
    if (link && /^https?:\/\//i.test(link.textContent.trim())) continue;
    const matches = findUnits(node.data);
    if (!matches.length) continue;
    // Leave `<span>10:30</span><small>PM</small>` untouched when AM/PM lives in an adjacent inline sibling.
    if (followedByMeridiem(followingInlineText(node), matches.at(-1)!, node.data.length)) {
      matches.pop();
      if (!matches.length) continue;
    }
    // A bold value can be followed by its equivalent in plain text, such as `<b>12 km</b> (7.5 mi)`.
    const last = matches.at(-1)!, after = parent.nextSibling;
    if (last.end === node.data.length && !last.collapsed && parent.matches("strong,b,em,i") && parent.lastChild === node && after instanceof Text) {
      const equivalent = matchLeadingUnitEquivalent(after.data, last);
      if (equivalent) {
        last.raw += after.data.slice(0, equivalent);
        last.collapsed = true;
        after.data = after.data.slice(equivalent);
      }
    }
    const fragment = document.createDocumentFragment();
    let from = 0;
    for (const match of matches) {
      fragment.append(node.data.slice(from, match.start));
      const target = document.createElement("span");
      target.dataset.noUnits = "";
      mounted.set(target, mount(UnitValue, { target, props: { room, match, insideLink: !!parent.closest("a,button") } }));
      fragment.append(target);
      from = match.end;
    }
    fragment.append(node.data.slice(from));
    node.replaceWith(fragment);
  }
}

const mounted = new Map<Node, ReturnType<typeof UnitValue>>();

/** Also covers what a script writes later, such as the result of a calculator. */
export function watchUnits(room: FrameRoom) {
  convert(document.body, room);
  new MutationObserver(changes => {
    for (const { addedNodes } of changes) for (const node of addedNodes) if (node.isConnected) convert(node, room);
    for (const [target, component] of mounted) if (!target.isConnected) {
      mounted.delete(target);
      void unmount(component);
    }
  }).observe(document.body, { childList: true, subtree: true });
}
