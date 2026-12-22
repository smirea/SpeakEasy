import { findUnits, matchLeadingUnitEquivalent } from "@repo/shared/units";

const SKIP =
  "script,style,noscript,template,code,pre,textarea,input,select,option,svg,math," +
  "speakeasy-price,speakeasy-distance,speakeasy-temp,speakeasy-item,speakeasy-vote,speakeasy-currency," +
  "[contenteditable],[data-no-currency],[data-no-units]";

function shouldSkip(node: Text) {
  if (!/\d/.test(node.data)) return true;
  const parent = node.parentElement;
  if (!parent || parent.closest(SKIP)) return true;
  const link = parent.closest("a");
  if (link && /^https?:\/\//i.test(link.textContent.trim())) return true;
  return false;
}

function scan(root: Node) {
  if (!document.body) return;
  const nodes: Text[] = [];
  if (root.nodeType === Node.TEXT_NODE) {
    if (!shouldSkip(root as Text)) nodes.push(root as Text);
  } else if (root.nodeType === Node.ELEMENT_NODE || root.nodeType === Node.DOCUMENT_FRAGMENT_NODE) {
    if (root instanceof Element && root.closest(SKIP)) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode as Text;
      if (!shouldSkip(node)) nodes.push(node);
    }
  }
  for (const node of nodes) {
    if (!node.isConnected) continue;
    const matches = findUnits(node.data);
    if (!matches.length) continue;
    const last = matches.at(-1)!;
    const parent = node.parentElement;
    if (
      last.end === node.data.length &&
      !last.collapsed &&
      parent &&
      parent.matches("strong, b, em, i") &&
      parent.lastChild === node &&
      parent.nextSibling?.nodeType === Node.TEXT_NODE
    ) {
      const sibling = parent.nextSibling as Text;
      const consumed = matchLeadingUnitEquivalent(sibling.data, last);
      if (consumed > 0) {
        last.raw += sibling.data.slice(0, consumed);
        last.collapsed = true;
        sibling.data = sibling.data.slice(consumed);
      }
    }
    let start = 0;
    const fragment = document.createDocumentFragment();
    for (const match of matches) {
      if (match.start > start) fragment.append(node.data.slice(start, match.start));
      let el: HTMLElement;
      if (match.kind === "currency") {
        el = document.createElement("speakeasy-price");
        el.setAttribute("amount", String(match.amount));
        el.setAttribute("currency", match.currency);
        if (match.unit) el.setAttribute("unit", match.unit);
      } else if (match.kind === "distance") {
        el = document.createElement("speakeasy-distance");
        el.setAttribute("value", String(match.value));
        el.setAttribute("unit", match.unit);
        if (match.perHour) el.setAttribute("per-hour", "");
        if (match.perUnit) el.setAttribute("per-unit", match.perUnit);
      } else {
        el = document.createElement("speakeasy-temp");
        el.setAttribute("value", String(match.value));
        el.setAttribute("unit", match.unit);
        if (match.precision) el.setAttribute("precision", String(match.precision));
      }
      el.setAttribute("data-auto", "");
      if (match.max !== undefined) el.setAttribute("max", String(match.max));
      if (match.prefix) el.setAttribute("prefix", match.prefix);
      if (match.collapsed) el.setAttribute("collapsed", "");
      el.setAttribute("original", match.raw);
      // Keep original text in light DOM so authored scripts reading parent.textContent stay intact.
      el.textContent = match.raw;
      fragment.append(el);
      start = match.end;
    }
    if (start < node.data.length) fragment.append(node.data.slice(start));
    node.replaceWith(fragment);
  }
}

function start() {
  if (!document.body) return;
  // Scan static markup present at load. Script-rendered values use <speakeasy-price>/<speakeasy-distance>/<speakeasy-temp>
  // or speakeasy.price()/distance()/temp() so client-side frameworks never lose text-node references.
  scan(document.body);
}

if (document.readyState === "loading") addEventListener("DOMContentLoaded", start, { once: true });
else start();
