import { findCurrencies, matchLeadingEquivalent } from "@repo/shared/currency";

const SKIP =
  "script,style,noscript,template,code,pre,textarea,input,select,option,svg,math," +
  "speakeasy-price,speakeasy-item,speakeasy-vote,speakeasy-currency,[contenteditable],[data-no-currency]";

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
    const matches = findCurrencies(node.data);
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
      const consumed = matchLeadingEquivalent(sibling.data, last.currency, last.unit);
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
      const el = document.createElement("speakeasy-price");
      el.setAttribute("data-auto", "");
      el.setAttribute("amount", String(match.amount));
      el.setAttribute("currency", match.currency);
      if (match.max !== undefined) el.setAttribute("max", String(match.max));
      if (match.prefix) el.setAttribute("prefix", match.prefix);
      if (match.unit) el.setAttribute("unit", match.unit);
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
  // Scan static markup present at load. Avoid observing arbitrary body mutations so
  // client-side frameworks (React/Preact/Lit) and dynamic `speakeasy.price()` outputs stay untouched.
  scan(document.body);

  // Dynamic regions can explicitly opt in with `data-auto-currency`.
  const regions = document.querySelectorAll("[data-auto-currency]");
  if (!regions.length) return;
  const pending = new Set<Node>();
  let scheduled = false;
  const observer = new MutationObserver(records => {
    for (const record of records) {
      if (record.type === "characterData") pending.add(record.target);
      else for (const added of record.addedNodes) pending.add(added);
    }
    if (pending.size && !scheduled) {
      scheduled = true;
      queueMicrotask(() => {
        scheduled = false;
        const batch = [...pending];
        pending.clear();
        for (const node of batch) {
          if (node.isConnected) scan(node);
        }
        // Discard mutations produced by our own replacements above.
        observer.takeRecords();
      });
    }
  });
  for (const region of regions) {
    observer.observe(region, { childList: true, characterData: true, subtree: true });
  }
}

if (document.readyState === "loading") addEventListener("DOMContentLoaded", start, { once: true });
else start();
