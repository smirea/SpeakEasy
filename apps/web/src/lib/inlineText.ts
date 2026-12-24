const blockBoundary =
  "address,article,aside,blockquote,br,dd,div,dl,dt,fieldset,figcaption,figure,footer,form,h1,h2,h3,h4,h5,h6,header,hr,li,main,nav,ol,p,pre,section,table,tbody,td,tfoot,th,thead,tr,ul";

/** Returns the first non-whitespace text following `node` within the same inline formatting flow. */
export function followingInlineText(node: Text): string {
  let current: Node | null = node;
  let text = "";
  while (current) {
    let sib = current.nextSibling;
    while (sib) {
      if (sib instanceof Element && sib.matches(blockBoundary)) return text;
      text += sib.textContent ?? "";
      if (/\S/.test(text)) return text;
      sib = sib.nextSibling;
    }
    const parentEl: Element | null = current.parentElement;
    if (!parentEl || parentEl.matches(blockBoundary)) break;
    current = parentEl;
  }
  return text;
}
