import { maxText } from "@repo/shared";

export type FrameKind = "card" | "artifact" | "email";

function emailBootstrap() {
  return `<!doctype html><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
@layer base {
:root{color-scheme:light;background:#fff;color:#111;font:14px/1.5 system-ui,-apple-system,sans-serif}
body{margin:0;padding:14px 16px;display:flow-root;overflow-wrap:break-word;overflow-x:auto}
img{max-width:100%;height:auto}
a{color:#0969da}
blockquote{margin:8px 0;padding-left:12px;border-left:2px solid #d0d7de;color:#57606a}
}
</style>
<script>
(() => {
  const root = document.documentElement;
  const {port1, port2} = new MessageChannel();
  const post = port1.postMessage.bind(port1);
  function allowedHref(raw) {
    if (typeof raw !== "string") return "";
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith("#")) return "";
    try {
      const url = new URL(trimmed);
      if (url.protocol === "mailto:" || url.protocol === "tel:") return "native";
      return (url.protocol === "http:" || url.protocol === "https:") && url.origin !== location.origin ? "external" : "";
    } catch {
      return "";
    }
  }
  let last;
  function measure() {
    const body = document.body;
    let bodyHeight = 0;
    if (body) {
      const cs = getComputedStyle(body);
      bodyHeight = Math.max(body.scrollHeight, body.getBoundingClientRect().height) +
        (parseFloat(cs.marginTop) || 0) + (parseFloat(cs.marginBottom) || 0);
    }
    const overflow = root.scrollHeight > root.clientHeight ? root.scrollHeight : 0;
    const value = Math.ceil(Math.max(bodyHeight, overflow));
    if (!value || last === value) return;
    last = value;
    post({type:"height", value});
  }
  addEventListener("DOMContentLoaded", () => {
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    if (document.body) observer.observe(document.body);
    measure();
  });
  addEventListener("load", measure);
  document.addEventListener("load", measure, true);
  function prepareLink(e) {
    const path = e.composedPath?.();
    const link = path?.find(node => node instanceof Element && node.matches?.("a,area")) ?? e.target?.closest?.("a,area");
    if (!link) return null;
    const raw = (link.getAttribute("href") ?? link.getAttributeNS("http://www.w3.org/1999/xlink", "href"))?.trim();
    if (!raw || raw.startsWith("#")) return null;
    const kind = allowedHref(raw);
    if (!kind) return false;
    if (kind === "external") {
      link.setAttribute("target", "_blank");
      const rel = new Set((link.getAttribute("rel") || "").split(/\\s+/).filter(Boolean));
      rel.add("noopener");
      rel.add("noreferrer");
      link.setAttribute("rel", [...rel].join(" "));
    }
    return true;
  }
  addEventListener("click", e => {
    if (prepareLink(e) === false) e.preventDefault();
  }, true);
  addEventListener("auxclick", e => {
    if (prepareLink(e) === false) e.preventDefault();
  }, true);
  const target = location.hostname === "speakeasy-pages.stf.lol" || location.hostname === "speakeasy-artifacts.stf.lol"
    ? "https://speakeasy.stf.lol" : "*";
  parent.postMessage("speakeasy.ready", target, [port2]);
})();
</script>`;
}

// Run before authored scripts. Keep the sending port private so a page cannot
// bypass the frame's activation check with a synthetic window message.
function bootstrap(kind: FrameKind) {
  if (kind === "email") return emailBootstrap();
  const artifact = kind === "artifact";
  return `<!doctype html><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
/* Authored CSS often resets html padding, which would push text against the pane's edges. */
:root[data-speakeasy-kind="inline"]{padding-inline:var(--gutter-start,0px) var(--gutter-end,0px)!important}
@layer theme,base,components,utilities;
@layer base {
:root{color-scheme:light dark;font:14px/1.5 var(--font,system-ui);color:var(--ink,CanvasText)}
body{margin:0;display:flow-root}*{box-sizing:border-box}img,svg,canvas{max-width:100%}
button,input,textarea,select{font:inherit;color:inherit}
}
</style>
<script>
(() => {
  const root = document.documentElement;
  root.dataset.speakeasyKind = ${JSON.stringify(artifact ? "artifact" : "inline")};
  const {port1, port2} = new MessageChannel();
  const post = port1.postMessage.bind(port1);
  const activation = navigator.userActivation;
  function externalHref(raw) {
    if (typeof raw !== "string") return "";
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith("#")) return "";
    try {
      const url = new URL(trimmed);
      return (url.protocol === "http:" || url.protocol === "https:") && url.origin !== location.origin ? url.href : "";
    } catch {
      return "";
    }
  }
  // blocks.js draws the live parts and asks for it all at once when it has loaded. People can answer from the first tap on.
  let state, connected, known;
  const looking = new Promise(resolve => (known = resolve));
  Object.defineProperty(window, Symbol.for("speakeasy.blocks"), { value: receive => {
    connected = receive;
    if (state) receive(state);
    return value => post({ type: "act", value });
  } });
  window.speakeasy = Object.freeze({
    user: () => looking,
    draft(text) {
      if (!activation?.isActive || typeof text !== "string" || !text.trim() || text.length > ${maxText}) return false;
      post({ type: "draft", value: text });
      return true;
    }
  });
  let initialized = false;
  port1.onmessage = ({data}) => {
    if (data.type === "state") {
      state = data;
      const { id, name, avatar } = data.value.members.find(member => member.id === data.value.user);
      known({ id, name, avatar });
    }
    if (data.type !== "theme") return connected?.(data);
    root.dataset.speakeasyKind = data.fill ? "artifact" : "inline";
    root.dataset.speakeasyTheme = data.theme;
    root.dataset.theme = root.style.colorScheme = data.dark ? "dark" : "light";
    for (const [name, value] of Object.entries(data.variables)) root.style.setProperty("--"+name, value);
    window.dispatchEvent(new Event("themechange"));
    if (!initialized && data.fill) {
      const restore = () => {
        scrollTo(0, data.position);
        addEventListener("scroll", () => post({ type: "scroll", value: scrollY }), { passive: true });
      };
      if (document.readyState === "loading") addEventListener("DOMContentLoaded", restore, { once: true });
      else restore();
    }
    initialized = true;
  };
  let last;
  function measure() {
    const value = Math.ceil(Math.max(root.getBoundingClientRect().height,
      root.scrollHeight > root.clientHeight ? root.scrollHeight : 0));
    if (last === value) return;
    last = value;
    post({type:"height", value});
  }
  addEventListener("DOMContentLoaded", () => {
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    if (document.body) observer.observe(document.body);
    measure();
  });
  function prepareLink(e) {
    const path = e.composedPath?.();
    const link = path?.find(node => node instanceof Element && node.matches?.("a,area")) ?? e.target?.closest?.("a,area");
    if (!link) return null;
    const raw = (link.getAttribute("href") ?? link.getAttributeNS("http://www.w3.org/1999/xlink", "href"))?.trim();
    if (!raw || raw.startsWith("#")) return null;
    if (!externalHref(raw)) return false;
    link.setAttribute("target", "_blank");
    const rel = new Set((link.getAttribute("rel") || "").split(/\\s+/).filter(Boolean));
    rel.add("noopener");
    rel.add("noreferrer");
    link.setAttribute("rel", [...rel].join(" "));
    return true;
  }
  addEventListener("click", e => {
    if (prepareLink(e) === false) e.preventDefault();
  }, true);
  addEventListener("auxclick", e => {
    if (prepareLink(e) === false) e.preventDefault();
  }, true);
  const target = location.hostname === "speakeasy-pages.stf.lol" || location.hostname === "speakeasy-artifacts.stf.lol"
    ? "https://speakeasy.stf.lol" : "*";
  parent.postMessage("speakeasy.ready", target, [port2]);
})();
</script>
<script type="module" src="/blocks.js"></script>`;
}

// A card can navigate itself to an artifact URL. Keep that document inert until
// the app confirms the requesting window is its artifact frame. A nested frame
// must never be able to get that confirmation from its own untrusted parent.
function awaitHost(source: string) {
  return `<!doctype html><meta charset="utf-8"><script>
if (parent === top && parent !== window) {
  const {port1, port2} = new MessageChannel();
  port1.onmessage = ({data}) => {
    if (data !== "render") return;
    port1.close();
    document.open();
    document.write(${JSON.stringify(source).replaceAll("<", "\\u003c")});
    document.close();
  };
  const host = location.hostname === "speakeasy-artifacts.stf.lol" ? "https://speakeasy.stf.lol" : "*";
  parent.postMessage("speakeasy.load", host, [port2]);
}
</script>`;
}

/**
 * The whole page as text, for an app to keep and show without a connection. Text stays inert here, so a card that
 * navigates to it gets nothing that runs on this origin. The address is as secret as the page itself.
 */
export function frameCopy(html: string, kind: FrameKind) {
  return new Response(bootstrap(kind) + html, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex",
    },
  });
}

export function frameResponse(html: string, kind: FrameKind, prod = false): Response {
  const source = bootstrap(kind) + html;
  const csp =
    "sandbox allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox; base-uri 'none'; form-action 'none'" +
    (prod ? "; frame-ancestors https://speakeasy.stf.lol" : "");
  return new Response(kind === "artifact" ? awaitHost(source) : source, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      // Cards and artifacts each have a session-free origin. An opaque origin would drop the
      // referrer that website-restricted keys (Google Maps Places) require. strict-origin
      // sends only the origin, so the page capability in the path stays private.
      "Content-Security-Policy": csp,
      "Referrer-Policy": "strict-origin",
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex",
      "X-DNS-Prefetch-Control": "off",
      "Permissions-Policy":
        "camera=(), microphone=(), geolocation=(), payment=(), clipboard-read=(), clipboard-write=()",
    },
  });
}
