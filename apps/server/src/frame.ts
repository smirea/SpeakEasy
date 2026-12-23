import { maxText } from "@repo/shared";
import { tripScript } from "./frame-trip.ts";

// Run before authored scripts. Keep the sending port private so a page cannot
// bypass the frame's activation check with a synthetic window message.
function bootstrap(artifact: boolean) {
  return `<!doctype html><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
/* Before theme.css, --muted was a background and --muted-foreground was text. */
:where(:root){--muted:var(--soft)}
/* Cards often reset html padding, which would push text against the chat pane's edges. */
:root[data-speakeasy-kind="inline"]{padding-inline:var(--gutter-start,0px) var(--gutter-end,0px)!important}
@layer theme,base,components,utilities;
@layer base {
:root{color-scheme:light dark;font:14px/1.5 var(--font-sans,system-ui);color:var(--foreground,CanvasText)}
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
  function user() {
    return new Promise((resolve, reject) => {
      if (parent === window) throw new Error("Open this artifact in SpeakEasy to read the viewer.");
      const {port1: reply, port2: receiver} = new MessageChannel();
      // The message keeps the shape it had when pages also had storage, so an app tab loaded
      // before that was removed still answers it.
      post({type: "storage", value: {op: "user"}}, [receiver]);
      reply.onmessage = ({data}) => {
        reply.close();
        if (data.error) reject(new Error(data.error));
        else resolve(data.result);
      };
    });
  }
${tripScript}
  window.speakeasy = window.chat = window.ember = Object.freeze({
    user,
    lists: trip.lists,
    itinerary: trip.itinerary,
    price: trip.price,
    distance: trip.distance,
    temp: trip.temp,
    draft(text) { return this.send(text); },
    send(text, data) {
      if (!activation?.isActive || typeof text !== "string" || !text.trim()) return false;
      try {
        const value = text + (data === undefined ? "" : "\\n" + JSON.stringify(data));
        if (value.length > ${maxText}) return false;
        post({type:"draft", value});
        return true;
      } catch {
        return false;
      }
    }
  });
  let initialized = false;
  port1.onmessage = ({data}) => {
    if (data.type === "trip" || data.type === "focus") return trip.receive(data);
    // Only the theme comes without a type. An older app tab may still send types that are gone.
    if (data.type) return;
    root.dataset.speakeasyTheme = data.theme;
    root.dataset.theme = root.style.colorScheme = data.dark ? "dark" : "light";
    for (const [name, value] of Object.entries(data.variables)) root.style.setProperty("--"+name, value);
    window.dispatchEvent(new Event("themechange"));
    if (!initialized && data.page) {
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
<script type="module" src="/units.js"></script>`;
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
export function frameCopy(html: string, artifact: boolean) {
  return new Response(bootstrap(artifact) + html, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex",
    },
  });
}

export function frameResponse(html: string, artifact: boolean, prod = false): Response {
  const source = bootstrap(artifact) + html;
  const csp =
    "sandbox allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox; base-uri 'none'; form-action 'none'" +
    (prod ? "; frame-ancestors https://speakeasy.stf.lol" : "");
  return new Response(artifact ? awaitHost(source) : source, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      // Cards and artifacts each have a session-free origin. An opaque origin would drop the
      // referrer that website-restricted keys (Google Maps Places and Routes) require. strict-origin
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
