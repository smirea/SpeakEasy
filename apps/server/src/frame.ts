import { tripScript } from "./frame-trip.ts";

// Run before authored scripts. Keep the sending port private so a page cannot
// bypass the frame's activation check with a synthetic window message.
function bootstrap(artifact: boolean) {
  return `<!doctype html><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
/* Before theme.css, --muted was a background and --muted-foreground was text. */
:where(:root){--muted:var(--soft)}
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
  const listeners = new Set();
  function request(value) {
    return new Promise((resolve, reject) => {
      if (parent === window) throw new Error("Open this artifact in SpeakEasy to use storage.");
      const {port1: reply, port2: receiver} = new MessageChannel();
      post({type: "storage", value}, [receiver]);
      reply.onmessage = ({data}) => {
        reply.close();
        if (data.error) reject(new Error(data.error));
        else resolve(data.result);
      };
    });
  }
  function store(shared) {
    function records(perUser) {
      function call(op, key, value) {
        return request({op, key, value, shared, perUser});
      }
      return {
        get: key => call("get", key),
        set: (key, value) => call("set", key, value),
        delete: key => call("delete", key),
        list: () => call("list"),
        ...(perUser && {values: key => call("values", key), entries: key => call("entries", key)}),
      };
    }
    return {
      ...records(false),
      perUser: Object.freeze(records(true)),
      onChange(callback) {
        if (typeof callback !== "function") throw new TypeError("Supply a change handler.");
        const listener = {shared, callback};
        listeners.add(listener);
        if (shared !== undefined) post({type: "subscribe", value: shared});
        return () => listeners.delete(listener);
      },
    };
  }
${tripScript}
  window.speakeasy = window.chat = window.ember = Object.freeze({
    user: () => request({op: "user"}),
    lists: trip.lists,
    price: trip.price,
    storage: Object.freeze({
      ...store(),
      shared(name) {
        if (typeof name !== "string") throw new TypeError("Supply a shared store name.");
        return Object.freeze(store(name));
      },
    }),
    draft(text) { return this.send(text); },
    send(text, data) {
      if (!activation?.isActive || typeof text !== "string" || !text.trim()) return false;
      try {
        const value = text + (data === undefined ? "" : "\\n" + JSON.stringify(data));
        if (value.length > 4000) return false;
        post({type:"draft", value});
        return true;
      } catch {
        return false;
      }
    }
  });
  let initialized = false;
  port1.onmessage = ({data}) => {
    if (data.type === "change") {
      for (const {shared, callback} of listeners) {
        if (data.all || shared === data.shared) queueMicrotask(callback);
      }
      return;
    }
    if (data.type === "trip" || data.type === "focus") return trip.receive(data);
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
  addEventListener("click", e => {
    const link = e.target.closest?.("a,area");
    if (link && !link.getAttribute("href")?.startsWith("#")) e.preventDefault();
  }, true);
  const target = location.hostname === "speakeasy-pages.stf.lol" || location.hostname === "speakeasy-artifacts.stf.lol"
    ? "https://speakeasy.stf.lol" : "*";
  parent.postMessage("speakeasy.ready", target, [port2]);
})();
</script>`;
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

export function frameResponse(html: string, artifact: boolean, prod = false): Response {
  const source = bootstrap(artifact) + html;
  const csp =
    "sandbox allow-scripts allow-same-origin; base-uri 'none'; form-action 'none'" +
    (prod ? "; frame-ancestors https://speakeasy.stf.lol" : "");
  return new Response(artifact ? awaitHost(source) : source, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      // Cards and artifacts each have a session-free origin. An opaque origin would drop the
      // referrer that website-restricted keys (Google Maps Places and Routes) require. strict-origin
      // sends only the origin, so the page capability in the path stays private.
      "Content-Security-Policy": csp,
      "Referrer-Policy": "strict-origin",
      "Cache-Control": "private, max-age=3600, immutable",
      "X-Content-Type-Options": "nosniff",
      "X-DNS-Prefetch-Control": "off",
      "Permissions-Policy":
        "camera=(), microphone=(), geolocation=(), payment=(), clipboard-read=(), clipboard-write=()",
    },
  });
}
