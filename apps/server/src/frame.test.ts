import { expect, test } from "bun:test";
import { frameCopy, frameResponse } from "./frame.ts";

function extractBootstrapScript(html: string) {
  const match = html.match(/<script(?:\s+nonce="[^"]+")?>([\s\S]*?)<\/script>/);
  if (!match) throw new Error("Missing bootstrap script");
  return match[1];
}

function makeLink(href: string | null, attrs: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(attrs));
  if (href !== null) map.set("href", href);
  return {
    matches(selector: string) {
      return selector.split(",").includes("a");
    },
    getAttribute(name: string) {
      return map.get(name) ?? null;
    },
    getAttributeNS(_ns: string, name: string) {
      return map.get(name) ?? null;
    },
    setAttribute(name: string, value: string) {
      map.set(name, value);
    },
    closest() {
      return this;
    },
    attrs: map,
  };
}

function runLinkHandler(script: string, origin = "https://speakeasy-pages.stf.lol") {
  const listeners = new Map<string, ((event: unknown) => void)[]>();
  const fakeElement = class {};
  const fn = new Function(
    "window",
    "document",
    "location",
    "parent",
    "navigator",
    "CSSStyleSheet",
    "customElements",
    "Element",
    "Event",
    "EventTarget",
    "Document",
    "DocumentFragment",
    "Node",
    "HTMLElement",
    "addEventListener",
    script,
  );
  const noop = () => {};
  const fakeWindow = { dispatchEvent: noop };
  const fakeDoc = {
    documentElement: { dataset: {}, style: { setProperty: noop }, getBoundingClientRect: () => ({ height: 0 }) },
    readyState: "complete",
    addEventListener: noop,
  };
  const fakeProto = { prototype: { addEventListener: noop, createElement: noop, attachShadow: noop, replaceChildren: noop, getRootNode: noop } };
  const fakeEvent = { prototype: Object.defineProperty({}, "target", { get: () => null, configurable: true }) };
  fn(
    fakeWindow,
    fakeDoc,
    { origin, hostname: new URL(origin).hostname },
    { postMessage: noop },
    {},
    class { replaceSync = noop; },
    { define: noop },
    fakeElement,
    fakeEvent,
    fakeProto,
    fakeProto,
    fakeProto,
    fakeProto,
    class {},
    (type: string, cb: (event: unknown) => void) => {
      const list = listeners.get(type) ?? [];
      list.push(cb);
      listeners.set(type, list);
    },
  );
  return (type: "click" | "auxclick", href: string | null, attrs: Record<string, string> = {}) => {
    const link = Object.assign(new fakeElement(), makeLink(href, attrs));
    let prevented = false;
    const event = {
      target: link,
      composedPath: () => [link],
      preventDefault() {
        prevented = true;
      },
    };
    for (const cb of listeners.get(type) ?? []) cb(event);
    return { prevented, target: link.attrs.get("target"), rel: link.attrs.get("rel") };
  };
}

test("Card and artifact frames allow unsandboxed popups for external links while preserving frame isolation", async () => {
  const card = frameResponse('<a href="https://www.airbnb.com/rooms/1">Stay</a>', "card", true);
  const artifact = frameResponse('<a href="https://maps.google.com/?q=1,2">Map</a>', "artifact", true);
  const email = frameResponse('<a href="https://www.airbnb.com/rooms/1">Receipt</a>', "email", true);
  for (const res of [card, artifact, email]) {
    const csp = res.headers.get("Content-Security-Policy") ?? "";
    expect(csp).toContain("sandbox allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox");
    expect(csp).toContain("base-uri 'none'");
    expect(csp).toContain("form-action 'none'");
    expect(csp).toContain("frame-ancestors https://speakeasy.stf.lol");
    expect(csp).not.toContain("allow-top-navigation");
    expect(csp).not.toContain("allow-forms");
  }
});

test("Frame link interception opens external http(s) links in a new tab and blocks non-external frame navigations", async () => {
  const html = await frameResponse("<p>demo</p>", "card", true).text();
  const dispatch = runLinkHandler(extractBootstrapScript(html));

  const external = dispatch("click", "https://www.airbnb.com/rooms/44003713");
  expect(external.prevented).toBe(false);
  expect(external.target).toBe("_blank");
  expect(external.rel?.split(" ").sort()).toEqual(["noopener", "noreferrer"]);

  const existingRel = dispatch("auxclick", "https://www.google.com/maps/search/?api=1&query=19.4,-99.1", { rel: "external" });
  expect(existingRel.prevented).toBe(false);
  expect(existingRel.target).toBe("_blank");
  expect(existingRel.rel?.split(" ").sort()).toEqual(["external", "noopener", "noreferrer"]);

  const hash = dispatch("click", "#verdict");
  expect(hash.prevented).toBe(false);
  expect(hash.target).toBeUndefined();

  expect(dispatch("click", "javascript:alert(1)").prevented).toBe(true);
  expect(dispatch("click", "/api/page/abc").prevented).toBe(true);
  expect(dispatch("click", "?page=123").prevented).toBe(true);
  expect(dispatch("click", "https://speakeasy-pages.stf.lol/api/page/abc").prevented).toBe(true);
  expect(dispatch("auxclick", "https://speakeasy-pages.stf.lol/api/page/abc").prevented).toBe(true);
});

test("Email frames lock scripts to a per-response nonce, omit app bridges and allow external, mailto and tel links", async () => {
  const first = frameResponse('<img src=x onerror="alert(1)"><p>Receipt</p>', "email", true);
  const second = frameResponse("<p>Receipt</p>", "email", true);
  const csp1 = first.headers.get("Content-Security-Policy") ?? "";
  const csp2 = second.headers.get("Content-Security-Policy") ?? "";
  const nonce1 = /script-src 'nonce-([A-Za-z0-9_-]+)'/.exec(csp1)?.[1];
  const nonce2 = /script-src 'nonce-([A-Za-z0-9_-]+)'/.exec(csp2)?.[1];
  expect(nonce1).toBeString();
  expect(nonce2).toBeString();
  expect(nonce1).not.toBe(nonce2);
  expect(csp1).not.toContain("unsafe-inline");
  expect(first.headers.get("Cache-Control")).toBe("private, no-store");

  const html = await first.text();
  expect(html).toContain(`<meta http-equiv="Content-Security-Policy" content="script-src 'nonce-${nonce1}'">`);
  expect(html).toContain(`<script nonce="${nonce1}">`);
  expect(html).not.toContain("/blocks.js");
  expect(html).not.toContain("window.speakeasy");

  const copyHtml = await frameCopy("<p>Receipt</p>", "email").text();
  const copyNonce = /content="script-src 'nonce-([A-Za-z0-9_-]+)'"/.exec(copyHtml)?.[1];
  expect(copyNonce).toBeString();
  expect(copyHtml).toContain(`<script nonce="${copyNonce}">`);

  const dispatch = runLinkHandler(extractBootstrapScript(html));

  const external = dispatch("click", "https://www.airbnb.com/rooms/44003713");
  expect(external.prevented).toBe(false);
  expect(external.target).toBe("_blank");
  expect(external.rel?.split(" ").sort()).toEqual(["noopener", "noreferrer"]);

  const mailto = dispatch("click", "mailto:support@example.com");
  expect(mailto.prevented).toBe(false);
  expect(mailto.target).toBeUndefined();

  const tel = dispatch("click", "tel:+525534730881");
  expect(tel.prevented).toBe(false);
  expect(tel.target).toBeUndefined();

  expect(dispatch("click", "javascript:alert(1)").prevented).toBe(true);
  expect(dispatch("click", "https://speakeasy-pages.stf.lol/api/page/abc").prevented).toBe(true);
});
