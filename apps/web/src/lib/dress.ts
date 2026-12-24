import { amountRest, tableLook, termsLook, type TermsLook } from "@repo/shared";

// Markdown says what something is, not how it looks. This gives tables, notes and named lists their shape on the page.
// RichText has the styles, and `apps/ios/Shared/native.ts` makes the same choices for the iOS app.
const make = (tag: string, className: string, ...children: (Node | string)[]) => {
  const element = document.createElement(tag);
  element.className = className;
  element.append(...children);
  return element;
};
/** Something to size or move inside a cell, which itself can do neither. */
const wrap = (cell: Element) => cell.replaceChildren(make("span", "", ...cell.childNodes));
const text = (node: Element | undefined) => node?.textContent.trim() ?? "";
const isBold = (cell: Element) => !!cell.firstElementChild && [...cell.childNodes].every(node => node.nodeName === "STRONG" || !node.textContent?.trim());

/** The pixels something needs to stand side by side. Narrower than that, what belongs together stands under each other. */
const needs = new WeakMap<Element, number>();
const widths = new ResizeObserver(entries => {
  for (const { target, contentRect } of entries) {
    const need = needs.get(target);
    if (!contentRect.width) continue;
    if (need !== undefined) target.classList.toggle("stacked", contentRect.width < need);
    else {
      // Measured without the room it takes from the margins once it scrolls.
      target.classList.remove("scrolls");
      target.classList.toggle("scrolls", target.scrollWidth > target.clientWidth);
    }
  }
});
function fit(element: Element, need?: number) {
  if (need !== undefined) needs.set(element, need);
  widths.observe(element);
}

/** `2,050 MXN, with insurance`: the amount to compare, and under it the words. */
function splitAmount(cell: Element) {
  const first = cell.firstChild, at = amountRest(text(cell));
  if (at === undefined || first?.nodeType !== Node.TEXT_NODE || (first as Text).data.length < at) return;
  const rest = (first as Text).splitText(at);
  rest.data = rest.data.replace(/^,\s+/, "");
  const small = make("small", "");
  small.append(...[...cell.childNodes].slice(1));
  cell.append(small);
}

function facts(heads: Element[], cells: Element[]) {
  const wordy = cells.some(cell => text(cell).length > 16);
  const box = make("div", wordy ? "numbers wordy" : "numbers", ...cells.map((cell, i) => make("div", "", make("b", "", ...cell.childNodes), make("span", "", ...heads[i].childNodes))));
  // Side by side, or in even rows, so none is left alone on the last one.
  box.style.setProperty("--columns", wordy || cells.length === 2 || cells.length === 4 ? "2" : "3");
  fit(box, [...box.children].reduce((sum, { children: [value, name] }) => sum + Math.max(text(value).length * (wordy ? 8.8 : 13), text(name).length * 5.9) + 34, -34));
  return box;
}

function terms(pairs: { name: Element; words: Element }[], { need }: TermsLook) {
  const list = make("dl", need === undefined ? "terms stacked" : need ? "terms" : "terms brief", ...pairs.flatMap(({ name, words }) => [make("dt", "", ...name.childNodes), make("dd", "", ...words.childNodes)]));
  if (need) fit(list, need);
  return list;
}

export function dressTables(fragment: DocumentFragment) {
  for (const table of fragment.querySelectorAll("table")) {
    const rows = [...table.querySelectorAll("tr")].map(row => [...row.children]);
    if (rows.length < 2) continue;
    const [heads, ...body] = rows;
    const look = tableLook(rows.map(row => row.map(cell => ({ text: text(cell), bold: isBold(cell) }))));
    if (look.kind === "facts") {
      table.replaceWith(facts(heads, body[0]));
      continue;
    }
    if (look.kind === "terms") {
      table.replaceWith(terms(body.map(([name, words]) => ({ name, words })), look));
      continue;
    }
    for (const row of body) for (const cell of row.slice(1)) splitAmount(cell);
    if (look.kind === "bill") {
      const lines = body.map(([name, amount], i) => {
        const line = make("div", i === look.total ? "total" : "", make("span", "", ...name.childNodes), make("b", "", ...(amount?.childNodes ?? [])));
        if (look.shares?.[i]) line.style.setProperty("--share", String(look.shares[i]));
        return line;
      });
      const names = make("div", "names", ...heads.map(head => make("span", "", ...head.childNodes)));
      table.replaceWith(make("div", "bill", ...(names.textContent?.trim() ? [names] : []), ...lines));
      continue;
    }
    const box = make("div", `table ${look.kind}`);
    table.replaceWith(box);
    box.append(table);
    if (look.kind === "choices") {
      if (look.pick) for (const row of rows) row[look.pick]?.classList.add("pick");
      for (const row of body) if (isBold(row[0])) row[0].parentElement!.classList.add("total");
      box.style.setProperty("--choices", String(heads.length - 1));
      box.style.setProperty("--each", `${look.each}px`);
      if (look.pick) box.style.setProperty("--pick", String(look.pick - 1));
      for (const row of body) wrap(row[0]);
      fit(box, look.need);
      continue;
    }
    if (look.pick !== undefined) body[look.pick][0].parentElement!.classList.add("pick");
    if (heads.length === 2) box.classList.add("pair");
    if (!heads.some(text)) heads[0].parentElement!.hidden = true;
    for (const row of rows) for (const i of look.amounts) row[i]?.classList.add("amount");
    for (const row of body) for (const [i, cell] of row.entries()) {
      const label = text(heads[i]);
      if (text(cell).length <= 14) cell.classList.add("short");
      if (/\S{23}/.test(text(cell))) cell.classList.add("breaks");
      if (!i) {
        // A number alone doesn't say what it counts.
        if (/^\d+$/.test(text(cell)) && label) (cell as HTMLElement).dataset.unit = label.toLowerCase();
        continue;
      }
      if (label) (cell as HTMLElement).dataset.label = label;
      if (i === look.verdict) cell.classList.add("verdict");
      else if (look.long.includes(i)) cell.classList.add("long");
      if (!text(cell)) cell.classList.add("empty");
    }
    // A few short facts don't spread over a whole wide window.
    box.style.maxWidth = `${Math.max(480, look.need * 2)}px`;
    if (look.grid) {
      box.classList.add("grid");
      for (const cell of [...heads, ...body.map(row => row[0])]) wrap(cell);
    }
    fit(box, look.grid ? undefined : look.need);
  }
}

/** `- **When:** a sunny weekday` on every line is a name with its fact, not a bullet. */
export function dressLists(fragment: DocumentFragment) {
  for (const list of fragment.querySelectorAll("ul")) {
    const items = [...list.children].map(item => {
      const words = item.firstElementChild?.nodeName === "P" ? item.firstElementChild : item, name = words.firstChild;
      // Anything more than its one line, such as a second paragraph or a list below it, stays a list.
      if (words === item ? item.querySelector("p, ul, ol, pre, blockquote, table, details, aside, div") : item.children.length > 1) return;
      return name?.nodeName === "STRONG" && item.children[0] === (words === item ? name : words) && text(name as Element).endsWith(':') ? { words, name: name as Element } : undefined;
    });
    if (items.length < 2 || items.some(item => !item)) continue;
    const pairs = items.map(item => {
      const { words, name } = item!;
      name.remove();
      // The colon goes, and a link or an emoji in the name stays.
      let end: Node = name;
      while (end.lastChild) end = end.lastChild;
      end.textContent = end.textContent!.replace(/:\s*$/, "");
      return { name, words };
    });
    list.replaceWith(terms(pairs, termsLook(pairs.map(({ name, words }) => ({ name: text(name), words: text(words) })))));
  }
}

const mark = /^\s*\[!(IMPORTANT|WARNING|CAUTION|TIP|NOTE)\]([-+])?[ \t]*/i;
/** `> [!NOTE]- Title` as something that stands out, and folds when it says so. */
export function dressCallouts(fragment: DocumentFragment, fold?: (title: string, details: HTMLDetailsElement, open: boolean) => void) {
  for (const quote of fragment.querySelectorAll("blockquote")) {
    const first = quote.firstElementChild, words = first?.firstChild;
    const match = words?.nodeType === Node.TEXT_NODE ? mark.exec((words as Text).data) : null;
    if (!match || !first) continue;
    (words as Text).data = (words as Text).data.slice(match[0].length);
    // The rest of the first line is its title. A page keeps the line break as text, a message as an element.
    const title: Node[] = [];
    for (let node = first.firstChild; node; node = first.firstChild) {
      if (node.nodeName === "BR") {
        node.remove();
        break;
      }
      const at = node.nodeType === Node.TEXT_NODE ? (node as Text).data.indexOf("\n") : -1;
      if (at < 0) {
        title.push(node);
        node.remove();
        continue;
      }
      title.push(document.createTextNode((node as Text).data.slice(0, at)));
      (node as Text).data = (node as Text).data.slice(at + 1);
      break;
    }
    if (!first.childNodes.length) first.remove();
    const heading = title.map(node => node.textContent).join("").trim();
    const box = make(match[2] ? "details" : "aside", `callout ${match[1].toLowerCase()}`);
    if (heading || match[2]) box.append(make(match[2] ? "summary" : "strong", "", ...(heading ? title : ["More"])));
    box.append(make("div", "", ...quote.childNodes));
    if (box instanceof HTMLDetailsElement) {
      box.open = match[2] === "+";
      fold?.(heading, box, box.open);
    }
    quote.replaceWith(box);
  }
}
