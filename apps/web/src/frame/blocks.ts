import { voteScaleStyle } from "@repo/shared";
import { mount, unmount } from "svelte";
import { hoverTips } from "../lib/touchTip.ts";
import Framed from "./Framed.svelte";
import { FrameRoom } from "./room.svelte.ts";
import { watchUnits } from "./units.ts";

// The app's own blocks for an agent's HTML. They live in a shadow root, so the styles around them can't reach in.
const base = new CSSStyleSheet();
base.replaceSync(`
:host { display:block; color:var(--ink); font:14px/1.5 var(--font); text-align:start; }
*, ::before, ::after { box-sizing:border-box; margin:0; padding:0; border:0 solid; }
button, input, select { font:inherit; color:inherit; background:none; border-radius:0; text-align:inherit; letter-spacing:inherit; }
button, select { cursor:pointer; touch-action:manipulation; -webkit-tap-highlight-color:transparent; transition:color 115ms, background-color 115ms, scale 155ms var(--ease-settle); }
a { color:var(--accent); } b, strong { font-weight:620; } ol, ul { list-style:none; }
img, svg { display:block; } svg { flex-shrink:0; } :focus-visible { outline:2px solid var(--accent); }
@keyframes reveal { from { opacity:0; translate:0 3px; } }
${voteScaleStyle}`);
const tips = new CSSStyleSheet();
tips.replaceSync(`.touch-tip { position:fixed; inset:auto; margin:0; max-width:min(280px,calc(100vw - 16px)); padding:6px 10px; border:0; background:var(--ink); color:var(--surface); font:12.5px/1.4 var(--font); pointer-events:none; }`);
document.adoptedStyleSheets.push(tips);

const room = new FrameRoom();

customElements.define("speakeasy-items", class extends HTMLElement {
  private view?: ReturnType<typeof Framed>;
  private rows = "";
  connectedCallback() {
    let root = this.shadowRoot;
    if (!root) hoverTips(root = this.attachShadow({ mode: "open" }));
    root.adoptedStyleSheets = [base];
    const options = [...this.attributes].filter(({ name }) => /^[a-z]+$/.test(name) && !["view", "class", "style", "id"].includes(name))
      .map(({ name, value }) => (name === "map" ? name : `${name}="${value.replaceAll('"', "")}"`));
    // Kept and taken out: Google Maps adds a slot of its own, and the written rows would show up in it, on top of the map.
    this.rows = this.textContent.trim() || this.rows;
    this.replaceChildren();
    const rows = this.rows.split("\n").map(line => line.trim()).filter(Boolean);
    const source = [`:::items ${this.getAttribute("view") ?? "strip"} ${options.join(" ")}`, ...rows, ":::"].join("\n");
    this.view = mount(Framed, { target: root, props: { room, source } });
  }
  disconnectedCallback() {
    if (this.view) void unmount(this.view);
  }
});

const start = () => watchUnits(room);
if (document.readyState === "loading") addEventListener("DOMContentLoaded", start, { once: true });
else start();
