import { defaultCurrencies, voteLabels, voteLevels } from "@repo/shared";

// The list and price elements every card and page gets. They run inside the frame bootstrap, so they
// share its private port: authored scripts can read the lists but only a real tap can vote.
// Authored scripts run before the elements draw and may replace any DOM method, so a control never
// trusts the page's DOM. It acts only on a trusted event whose target is the control itself while
// the control sits in its element's own closed root, checked with functions captured here. One tap
// can therefore reach one control at most, whatever a page does to creation, listeners or events.
// A page can still dress a control up as something else, as any page can. It can't press it.
// Keep this plain JavaScript free of backticks, backslashes and "${" so it survives the template literal.

const style = `
:host{display:block;font:13.5px/1.45 var(--font-sans,system-ui);color:var(--foreground,CanvasText)}
:host([hidden]){display:none}
:host(speakeasy-price),:host(speakeasy-distance),:host(speakeasy-temp){display:inline;font:inherit;color:inherit;font-variant-numeric:tabular-nums}
.pr{display:inline;text-decoration-line:underline;text-decoration-style:dotted;text-decoration-color:color-mix(in srgb,currentColor 38%,transparent);text-decoration-thickness:1px;text-underline-offset:.18em;white-space:nowrap;transition:text-decoration-color .12s,color .12s}
.pr.btn{cursor:pointer}
.pr:hover,.pr.open,.pr:focus-visible{text-decoration-color:var(--accent);color:var(--accent-strong,var(--accent))}
.pr:focus-visible{outline:2px solid var(--accent);outline-offset:2px;border-radius:3px}
.tip{position:fixed;inset:auto;margin:0;z-index:2147483647;min-width:112px;max-width:min(260px,calc(100vw - 16px));padding:6px;border-radius:11px;border:1px solid var(--border,var(--line));background:var(--background,var(--surface));color:var(--foreground,var(--ink));box-shadow:var(--shadow,0 12px 32px rgb(0 0 0 / .28));font:13px/1.35 var(--font-sans,system-ui);font-variant-numeric:tabular-nums;text-align:left}
.tip-orig{padding:2px 6px 6px;margin-bottom:4px;border-bottom:1px solid var(--border,var(--line));color:var(--muted-foreground);font-size:11.5px;line-height:1.35;overflow-wrap:anywhere}
.tip-vals{display:flex;flex-direction:column;gap:1px}
.tip-val{display:block;width:100%;padding:4px 7px;border:0;border-radius:6px;background:transparent;color:inherit;font:520 13px/1.35 var(--font-sans,system-ui);white-space:nowrap;text-align:left;cursor:pointer;transition:background-color .11s,color .11s,scale .12s}
.tip-val:hover{background:var(--soft)}
.tip-val:active{scale:.97}
.tip-val.on{background:var(--accent-soft);color:var(--accent);font-weight:640}
:host(speakeasy-currency){display:inline-flex;vertical-align:middle}
:host(speakeasy-vote){min-width:0;max-width:100%}
:host(speakeasy-item){min-width:0;max-width:100%;container:item/inline-size;contain-intrinsic-inline-size:320px}
:host([data-speakeasy-focus]){outline:2px solid var(--accent);outline-offset:4px;border-radius:10px}
.votes{display:block;width:100%;min-width:0;container:votes/inline-size;contain-intrinsic-inline-size:284px}
.votes:has(.state){contain-intrinsic-inline-size:332px}
.vote-bar{display:flex;align-items:center;gap:6px;padding-bottom:10px}
.vote-row{display:flex;flex-wrap:nowrap;align-items:center;gap:clamp(2px,calc(1.6cqi - 1px),5px)}
.v{position:relative;display:inline-flex;align-items:center;justify-content:center;flex:none;height:30px;padding:0 clamp(3.5px,calc(3.4cqi - 2.5px),10px) 2px;border:0;border-radius:999px;background:transparent;color:var(--muted-foreground);font:560 clamp(8.5px,4.6cqi,12px)/1 var(--font-sans,system-ui);white-space:nowrap;cursor:pointer;transition:background-color .12s,color .12s,scale .15s}
.vote-bar:has(.state) .v{padding:0 clamp(3px,calc(2.5cqi - 2px),9px) 2px;font-size:clamp(8.5px,3.8cqi,11.5px)}
.v:hover{background:var(--soft);color:var(--foreground)}
.v:active{scale:.94}
.v.voted{background:var(--soft);color:var(--foreground)}
.v.mine{background:var(--accent-soft);color:var(--accent);font-weight:640}
.v.no.mine{background:color-mix(in srgb,var(--danger) 15%,transparent);color:var(--danger)}
.faces{position:absolute;left:50%;bottom:-9px;transform:translateX(-50%);display:inline-flex;align-items:center;pointer-events:none;z-index:1}
.face{display:inline-grid;place-items:center;width:17px;height:17px;border-radius:50%;overflow:hidden;background:var(--soft);color:var(--foreground);font-size:11px;line-height:1;font-weight:750;box-shadow:inset 0 0 0 1px var(--border,var(--line)),0 0 0 1.5px var(--background,var(--surface))}
.face.more{width:auto;min-width:17px;padding:0 3.5px;border-radius:999px;font-size:9px;font-variant-numeric:tabular-nums;color:var(--muted-foreground)}
.face+.face{margin-left:-2px}
.faces,.face,.face img,.pin svg{pointer-events:none}.face img{width:100%;height:100%;object-fit:cover}
.state{flex:none;padding:2px clamp(5px,1.8cqi,8px);border-radius:999px;background:var(--accent-soft);color:var(--accent);font-size:clamp(9.5px,3.2cqi,11px);font-weight:650;white-space:nowrap}
.state.backup{background:var(--soft);color:var(--muted-foreground)}
.row{display:flex;gap:14px;padding:10px 0}
.photo{width:116px;height:87px;flex:none;border-radius:9px;object-fit:cover;background:var(--soft)}
.body{flex:1;min-width:0;display:flex;flex-direction:column;gap:5px}
.head{display:flex;align-items:flex-start;justify-content:space-between;gap:10px}
.title{display:flex;align-items:center;gap:6px;min-width:0}
.name{min-width:0;overflow-wrap:anywhere;color:inherit;font:610 15px/1.3 var(--font-sans,system-ui);letter-spacing:-.015em;text-align:left;text-decoration:none}
a.name:hover{color:var(--accent)}
.prices{flex:none;text-align:right;font-variant-numeric:tabular-nums;line-height:1.25}
.price-main{display:block;font-size:14.5px;font-weight:630;color:var(--foreground)}
.price-sub{display:block;font-size:11px;color:var(--muted-foreground)}
.meta{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;color:var(--muted-foreground);font-size:12.5px}
.star{color:var(--accent)}
.num{font-variant-numeric:tabular-nums}
.map{display:inline-flex;align-items:center;gap:4px;color:var(--muted-foreground);font-size:12.5px;text-decoration:none;transition:color .12s}
.map:hover{color:var(--accent)}
.facts{display:flex;flex-wrap:wrap;gap:2px 8px;color:var(--muted-foreground);font-size:12px}
.fact+.fact::before{content:"·";margin-right:8px;opacity:.55}
.foot{display:flex;flex-direction:column;align-items:stretch;gap:6px;margin-top:auto;padding-top:4px}
.note{margin:0;color:var(--muted-foreground);font-size:12px;line-height:1.4;text-align:left}
.seg{display:inline-flex;align-items:center;gap:2px;padding:3px;border-radius:10px;border:1px solid var(--border);background:var(--soft)}
.cur{padding:4px 8px;border:0;border-radius:7px;background:transparent;color:var(--muted-foreground);font:620 11.5px/1.2 var(--font-sans,system-ui);letter-spacing:.03em;cursor:pointer;transition:background-color .12s,color .12s,scale .14s}
.cur:hover{color:var(--foreground)}
.cur:active{scale:.94}
.cur.on{background:var(--background);color:var(--accent);box-shadow:0 1px 2px rgb(0 0 0 / .16)}
@container item (max-width:460px){.row{flex-direction:column;gap:10px}.photo{width:100%;height:156px}}
@container votes (max-width:270px){.vote-bar{flex-direction:column;align-items:flex-start;gap:4px}.vote-bar:has(.state) .v{padding:0 clamp(3.5px,calc(3.4cqi - 2.5px),10px) 2px;font-size:clamp(8.5px,4.6cqi,12px)}.faces{bottom:-7px}.face{width:15px;height:15px;font-size:10px}.face.more{min-width:15px;padding:0 2.5px;font-size:8px}.face+.face{margin-left:-2px}}
@container votes (max-width:240px){.v{letter-spacing:-.015em}}
@media(prefers-reduced-motion:reduce){*{transition:none!important}}
`.replace(/\n/g, "");

const pin = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 10c0 5-8 12-8 12s-8-7-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>';

/** Expects `post` and `externalHref` in scope. Defines `trip` with `receive`, `lists` and `price`. */
export const tripScript = `
  const trip = (() => {
    let state = null, focus = null, settled = false, ready;
    const first = new Promise(resolve => { ready = resolve; });
    const watchers = new Set(), parts = new Set();
    const levels = ${JSON.stringify(voteLevels.map(level => [level, voteLabels[level]]))};
    const labels = { pick: "Pick", backup: "Backup" };
    const defaultCurrencies = ${JSON.stringify(defaultCurrencies)};
    const apply = Reflect.apply, getter = (owner, name) => Object.getOwnPropertyDescriptor(owner.prototype, name).get;
    const listen = EventTarget.prototype.addEventListener, create = Document.prototype.createElement;
    const attach = Element.prototype.attachShadow, fill = DocumentFragment.prototype.replaceChildren;
    const rootOf = Node.prototype.getRootNode, targetOf = getter(Event, "target");
    const control = (node, type, root, act) => apply(listen, node, [type, event => {
      if (event.isTrusted && apply(targetOf, event, []) === node && apply(rootOf, node, []) === root) act();
    }]);
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(${JSON.stringify(style)});
    function el(tag, name, text) {
      const node = apply(create, document, [tag]);
      if (name) node.className = name;
      if (text != null) node.textContent = text;
      return node;
    }
    const keyOf = data => (data.key || data.href || data.name || "").trim().toLowerCase().slice(0, 400);
    function read(host) {
      const attr = name => (host.getAttribute(name) || "").trim() || undefined;
      const num = name => {
        const value = attr(name);
        return value !== undefined && Number.isFinite(Number(value)) ? Number(value) : undefined;
      };
      const extras = [];
      for (const row of host.querySelectorAll(":scope > li")) {
        const text = row.textContent.trim(), at = text.indexOf(":");
        if (text) extras.push(at > 0 ? [text.slice(0, at).trim(), text.slice(at + 1).trim()] : ["", text]);
      }
      const currency = attr("currency");
      return {
        // A name longer than the server takes is cut here, so the vote still goes through.
        list: attr("list"), key: attr("key"), name: (attr("name") || "").slice(0, 120).trim() || undefined,
        href: attr("href"), photo: attr("photo"), rating: num("rating"), reviews: num("reviews"),
        price: num("price"), pricePerPerson: num("price-per-person"), currency: currency && currency.toUpperCase(),
        place: attr("place"), mapsUrl: attr("maps-url"), lat: num("lat"), lng: num("lng"),
        note: attr("note"), extras: extras.length ? extras : undefined,
      };
    }
    function lookup(data) {
      const list = state && state.lists.find(entry => entry.id === data.list);
      return { list, item: list && list.items.find(entry => entry.key === keyOf(data)) };
    }
    function formatOne(amount, code) {
      const whole = Math.abs(Math.round(amount * 100)) % 100 === 0;
      const digits = { maximumFractionDigits: Math.abs(amount) >= 100 || whole ? 0 : 2 };
      try {
        if (code) return new Intl.NumberFormat("en-US", { style: "currency", currency: code, ...digits }).format(amount);
      } catch {}
      return amount.toLocaleString("en-US", digits) + (code ? " " + code : "");
    }
    function convertOne(amount, from, to) {
      const rates = state && state.rates;
      if (rates && to && from && to !== from && rates[from] && rates[to]) {
        return { amount: amount / rates[from] * rates[to], code: to };
      }
      return { amount, code: from };
    }
    function price(amount, currency) {
      amount = amount == null || String(amount).trim() === "" ? NaN : Number(amount);
      if (!Number.isFinite(amount)) return "";
      const code = typeof currency === "string" ? currency.trim().toUpperCase() : "";
      const shown = convertOne(amount, code, state && state.currency);
      return formatOne(shown.amount, shown.code);
    }
    function formatSpan(amount, max, from, to, prefix, unit) {
      const low = convertOne(amount, from, to);
      let body = formatOne(low.amount, low.code);
      if (Number.isFinite(max)) {
        const high = convertOne(max, from, to);
        body += "–" + formatOne(high.amount, high.code);
      }
      return (prefix || "") + body + (unit || "");
    }
    const kmPerMile = 1.609344;
    function convertDist(value, from, to) {
      if (!to || from === to) return value;
      return from === "mi" ? value * kmPerMile : value / kmPerMile;
    }
    function formatDistNum(value, perHour) {
      const abs = Math.abs(value);
      const digits = perHour ? (abs >= 10 ? 0 : 1) : abs >= 50 ? 0 : abs < 0.1 && abs > 0 ? 2 : 1;
      const rounded = Number(value.toFixed(digits));
      return (rounded === 0 ? 0 : rounded).toLocaleString("en-US", { maximumFractionDigits: digits });
    }
    function formatDistSpan(value, max, from, to, prefix, perHour, perUnit) {
      const target = to || from;
      const label = perHour ? (target === "mi" ? "mph" : "km/h") : target;
      const low = formatDistNum(convertDist(value, from, target), perHour);
      const body = Number.isFinite(max) ? low + "–" + formatDistNum(convertDist(max, from, target), perHour) : low;
      return (prefix || "") + body + " " + label + (perUnit || "");
    }
    function distance(value, unit, perHour) {
      value = value == null || String(value).trim() === "" ? NaN : Number(value);
      if (!Number.isFinite(value)) return "";
      const raw = typeof unit === "string" ? unit.trim().toLowerCase() : "";
      const speed = !!perHour || raw === "mph" || raw === "mi/h" || raw === "km/h" || raw === "kph";
      const from = raw.startsWith("k") ? "km" : "mi";
      return formatDistSpan(value, NaN, from, (state && state.distance) || "", "", speed, "");
    }
    function convertTemp(value, from, to) {
      if (!to || from === to) return value;
      return from === "C" ? value * 9 / 5 + 32 : (value - 32) * 5 / 9;
    }
    function formatTempNum(value, precision) {
      const digits = precision > 0 ? 1 : 0;
      const rounded = Number(value.toFixed(digits));
      return (rounded === 0 ? 0 : rounded).toLocaleString("en-US", { maximumFractionDigits: digits });
    }
    function formatTempSpan(value, max, from, to, prefix, precision) {
      const target = to || from;
      const low = formatTempNum(convertTemp(value, from, target), precision);
      const body = Number.isFinite(max) ? low + "–" + formatTempNum(convertTemp(max, from, target), precision) : low;
      return (prefix || "") + body + "°" + target;
    }
    // Agents write the unit the way it reads: C, °C, celsius or degrees C.
    function tempUnit(unit) {
      const name = String(unit || "").trim().replace(/^(?:[°º]|deg(?:rees?)?)[ .]*/i, "");
      return name.toUpperCase().startsWith("C") ? "C" : "F";
    }
    function temp(value, unit) {
      value = value == null || String(value).trim() === "" ? NaN : Number(value);
      if (!Number.isFinite(value)) return "";
      const from = tempUnit(unit);
      const precision = Math.abs(value - Math.round(value)) > 1e-9 ? 1 : 0;
      return formatTempSpan(value, NaN, from, (state && state.temperature) || "", "", precision);
    }
    function currenciesFor(host, extra) {
      const rates = state && state.rates;
      if (!rates) return [];
      const custom = (host.getAttribute("currencies") || "").split(/[ ,]+/).filter(Boolean);
      const seen = new Set();
      const add = code => {
        const clean = typeof code === "string" ? code.trim().toUpperCase() : "";
        if (clean && rates[clean] && !seen.has(clean)) seen.add(clean);
      };
      if (custom.length) {
        for (const code of custom) add(code);
      } else {
        for (const code of defaultCurrencies) add(code);
        for (const list of (state && state.lists) || []) {
          for (const item of list.items) add(item.currency);
        }
      }
      add(state && state.currency);
      add(extra);
      return [...seen];
    }
    function face(user) {
      const node = el("span", "face");
      node.title = user.name;
      if (user.avatar) {
        const image = el("img");
        image.src = user.avatar;
        image.alt = "";
        node.append(image);
      } else {
        node.textContent = Array.from(user.initials || user.name.trim())[0] || "?";
        node.style.background = user.background || "";
        node.style.color = user.color || "";
      }
      return node;
    }
    function link(node, href, label) {
      node.href = href;
      node.target = "_blank";
      node.rel = "noopener noreferrer";
      if (label) node.setAttribute("aria-label", label);
      return node;
    }
    function votes(root, data) {
      const { list, item } = lookup(data);
      const box = el("div", "votes");
      box.hidden = !list || !data.name;
      if (box.hidden) return box;
      const bar = el("div", "vote-bar"), row = el("div", "vote-row");
      if (item && item.done) bar.append(el("span", "state done", "Done"));
      else if (item && labels[item.state]) bar.append(el("span", "state " + item.state, labels[item.state]));
      for (const [level, label] of levels) {
        const voters = item ? item.votes[level] : [];
        const mine = !!item && item.mine === level;
        const cls = "v " + level + (mine ? " mine" : voters.length ? " voted" : "");
        const button = el("button", cls, label);
        button.type = "button";
        button.setAttribute("aria-pressed", String(mine));
        if (voters.length) {
          button.setAttribute("aria-label", label + ": " + voters.map(voter => voter.name).join(", "));
          const faces = el("span", "faces");
          faces.setAttribute("aria-hidden", "true");
          const shown = voters.length > 3 ? voters.slice(0, 2) : voters;
          for (const voter of shown) faces.append(face(voter));
          if (voters.length > 3) faces.append(el("span", "face more", "+" + (voters.length - 2)));
          button.append(faces);
        }
        control(button, "click", root, () => {
          // Answer the tap now. The synced tally replaces this a moment later.
          for (const other of row.querySelectorAll(".v")) other.classList.toggle("mine", other === button && !mine);
          // The key this element looks itself up by goes along, so both sides name the item alike
          // even when the server drops a malformed link.
          post({ type: "trip", value: { op: "vote", level: mine ? null : level, item: { ...data, key: keyOf(data) } } });
        });
        row.append(button);
      }
      bar.append(row);
      box.append(bar);
      return box;
    }
    // The root and the drawing function stay in this closure. A page reaches neither.
    function define(name, render) {
      customElements.define(name, class extends HTMLElement {
        #root;
        static observedAttributes = [
          "list", "key", "name", "href", "photo", "rating", "reviews", "price", "price-per-person",
          "currency", "place", "maps-url", "lat", "lng", "note", "amount", "currencies",
          "max", "prefix", "unit", "original", "collapsed", "data-auto",
          "value", "per-hour", "per-unit", "precision",
        ];
        constructor() {
          super();
          this.#root = apply(attach, this, [{ mode: "closed" }]);
          this.#root.adoptedStyleSheets = [sheet];
        }
        connectedCallback() {
          parts.add(this);
          queueMicrotask(() => {
            this.draw();
            reveal(this);
          });
        }
        disconnectedCallback() {
          parts.delete(this);
          if (activeTip && activeTip.host === this) closeActiveTip();
        }
        attributeChangedCallback() {
          if (this.isConnected) this.draw();
        }
        draw() {
          apply(fill, this.#root, render(this, this.#root));
        }
      });
    }
    define("speakeasy-vote", (host, root) => [votes(root, read(host))]);
    define("speakeasy-item", (host, root) => {
      const data = read(host), row = el("article", "row"), body = el("div", "body");
      if (data.photo && data.photo.toLowerCase().startsWith("https://")) {
        const image = el("img", "photo");
        image.src = data.photo;
        image.alt = data.name || "";
        image.loading = "lazy";
        row.append(image);
      }
      const head = el("div", "head"), title = el("div", "title");
      const itemHref = externalHref(data.href);
      title.append(itemHref ? link(el("a", "name", data.name || itemHref), itemHref) : el("span", "name", data.name || ""));
      head.append(title);
      const total = data.price !== undefined ? price(data.price, data.currency) : "";
      const perPerson = data.pricePerPerson !== undefined ? price(data.pricePerPerson, data.currency) : "";
      if (total || perPerson) {
        const box = el("div", "prices");
        if (total && perPerson) {
          box.append(el("span", "price-main", total), el("span", "price-sub", perPerson + " / person"));
        } else if (total) {
          box.append(el("span", "price-main", total), el("span", "price-sub", "total"));
        } else {
          box.append(el("span", "price-main", perPerson), el("span", "price-sub", "/ person"));
        }
        head.append(box);
      }
      body.append(head);
      const query = data.lat !== undefined && data.lng !== undefined ? data.lat + "," + data.lng : data.place;
      const mapHref = externalHref(data.mapsUrl || (query ? "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(query) : ""));
      if (data.rating !== undefined || mapHref) {
        const meta = el("div", "meta");
        if (data.rating !== undefined) {
          const rating = el("span", "num");
          rating.append(el("span", "star", "★ "), document.createTextNode(String(data.rating) + (data.reviews !== undefined ? " (" + data.reviews.toLocaleString() + ")" : "")));
          meta.append(rating);
        }
        if (mapHref) {
          const map = el("a", "map");
          map.innerHTML = ${JSON.stringify(pin)};
          map.append(document.createTextNode(data.place || "Map"));
          meta.append(link(map, mapHref, (data.place || data.name || "Location") + " in Google Maps"));
        }
        body.append(meta);
      }
      if (data.extras) {
        const facts = el("div", "facts");
        for (const [label, value] of data.extras) facts.append(el("span", "fact", label ? label + ": " + value : value));
        body.append(facts);
      }
      const foot = el("div", "foot");
      if (data.note) foot.append(el("p", "note", data.note));
      foot.append(votes(root, data));
      body.append(foot);
      row.append(body);
      return [row];
    });
    let activeTip = null;
    function closeActiveTip() {
      if (!activeTip) return;
      const current = activeTip;
      activeTip = null;
      current.close();
    }
    addEventListener("pointerdown", e => {
      if (activeTip && !e.composedPath().includes(activeTip.host)) closeActiveTip();
    }, true);
    addEventListener("keydown", e => {
      if (activeTip && e.key === "Escape") closeActiveTip();
    });
    addEventListener("scroll", () => { if (activeTip) activeTip.place(); }, true);
    addEventListener("resize", () => { if (activeTip) activeTip.place(); });

    function renderInlineUnit(host, root, opts) {
      const interactive = !host.closest("a,button");
      const span = el("span", "pr" + (interactive && opts.rows.length ? " btn" : ""), opts.display);
      if (interactive && opts.rows.length) span.tabIndex = 0;
      if (!opts.rows.length) return [span];
      let tip = null, timer = 0;
      const clear = () => { clearTimeout(timer); timer = 0; };
      const place = () => {
        if (!tip) return;
        const rect = span.getBoundingClientRect();
        const w = tip.offsetWidth, h = tip.offsetHeight, gap = 7;
        const below = rect.top < h + gap + 12 && innerHeight - rect.bottom > rect.top;
        const top = below ? Math.min(innerHeight - h - 8, rect.bottom + gap) : Math.max(8, rect.top - h - gap);
        const left = Math.max(8, Math.min(rect.left + rect.width / 2 - w / 2, innerWidth - w - 8));
        tip.style.left = left + "px";
        tip.style.top = top + "px";
      };
      const close = () => {
        clear();
        span.classList.remove("open");
        if (tip) {
          try { if (tip.hidePopover && tip.matches(":popover-open")) tip.hidePopover(); } catch {}
          tip.remove();
          tip = null;
        }
        if (activeTip && activeTip.host === host) activeTip = null;
      };
      const openTip = () => {
        clear();
        if (activeTip && activeTip.host !== host) closeActiveTip();
        if (tip) return place();
        const box = el("div", "tip");
        box.setAttribute("popover", "manual");
        box.append(el("div", "tip-orig", opts.origLabel));
        const vals = el("div", "tip-vals");
        for (const row of opts.rows) {
          const on = opts.active === row.code;
          const btn = el("button", "tip-val" + (on ? " on" : ""), row.text);
          btn.type = "button";
          control(btn, "click", root, () => {
            const next = on ? "" : row.code;
            close();
            post({ type: "trip", value: { op: opts.op, value: next } });
          });
          vals.append(btn);
        }
        box.append(vals);
        apply(listen, box, ["pointerenter", clear]);
        apply(listen, box, ["pointerleave", e => { if (e.pointerType !== "touch") scheduleClose(); }]);
        root.append(box);
        tip = box;
        span.classList.add("open");
        try { if (box.showPopover) box.showPopover(); } catch {}
        activeTip = { host, close, place };
        place();
      };
      const scheduleOpen = () => { clear(); timer = setTimeout(openTip, 75); };
      const scheduleClose = () => { clear(); timer = setTimeout(close, 120); };
      apply(listen, span, ["pointerenter", e => { if (e.pointerType !== "touch") scheduleOpen(); }]);
      apply(listen, span, ["pointerleave", e => { if (e.pointerType !== "touch") scheduleClose(); }]);
      apply(listen, span, ["focus", () => { if (span.matches(":focus-visible")) openTip(); }]);
      apply(listen, span, ["blur", e => { if (!tip || !tip.contains(e.relatedTarget)) scheduleClose(); }]);
      if (interactive) {
        apply(listen, span, ["click", e => {
          if (getSelection && String(getSelection())) return;
          e.stopPropagation();
          if (tip) close();
          else openTip();
        }]);
        apply(listen, span, ["keydown", e => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            if (tip) close();
            else openTip();
          }
        }]);
      }
      return [span];
    }

    define("speakeasy-price", (host, root) => {
      const rawAmount = host.getAttribute("amount");
      const amount = rawAmount == null || rawAmount.trim() === "" ? NaN : Number(rawAmount);
      const rawMax = host.getAttribute("max");
      const max = rawMax == null || rawMax.trim() === "" ? NaN : Number(rawMax);
      const from = (host.getAttribute("currency") || "").trim().toUpperCase();
      const prefix = host.getAttribute("prefix") || "";
      const unit = host.getAttribute("unit") || "";
      const original = host.getAttribute("original") || "";
      const auto = host.hasAttribute("data-auto");
      const rates = state && state.rates;
      const to = (state && state.currency) || "";
      let display = "";
      if (Number.isFinite(amount)) {
        if (to && rates && rates[from] && rates[to]) display = formatSpan(amount, max, from, to, prefix, unit);
        else if (auto && original) display = original;
        else display = formatSpan(amount, max, from, "", prefix, unit);
      } else if (original) {
        display = original;
      }
      const codes = Number.isFinite(amount) && rates && rates[from] ? currenciesFor(host, from) : [];
      const rows = codes.map(code => ({ code, text: formatSpan(amount, max, from, code, prefix, unit) }));
      const origLabel = original || (Number.isFinite(amount) ? formatSpan(amount, max, from, "", prefix, unit) : "");
      return renderInlineUnit(host, root, { display, origLabel, rows, active: to, op: "currency" });
    });

    define("speakeasy-distance", (host, root) => {
      const rawVal = host.getAttribute("value");
      const value = rawVal == null || rawVal.trim() === "" ? NaN : Number(rawVal);
      const rawMax = host.getAttribute("max");
      const max = rawMax == null || rawMax.trim() === "" ? NaN : Number(rawMax);
      const rawUnit = (host.getAttribute("unit") || "").trim().toLowerCase();
      const perHour = host.hasAttribute("per-hour") || rawUnit === "mph" || rawUnit === "mi/h" || rawUnit === "km/h" || rawUnit === "kph";
      const from = rawUnit.startsWith("k") ? "km" : "mi";
      const prefix = host.getAttribute("prefix") || "";
      const perUnit = host.getAttribute("per-unit") || "";
      const original = host.getAttribute("original") || "";
      const auto = host.hasAttribute("data-auto");
      const to = (state && state.distance) || "";
      let display = "";
      if (Number.isFinite(value)) {
        if (to) display = formatDistSpan(value, max, from, to, prefix, perHour, perUnit);
        else if (auto && original) display = original;
        else display = formatDistSpan(value, max, from, "", prefix, perHour, perUnit);
      } else if (original) {
        display = original;
      }
      const rows = Number.isFinite(value)
        ? ["mi", "km"].map(code => ({ code, text: formatDistSpan(value, max, from, code, prefix, perHour, perUnit) }))
        : [];
      const origLabel = original || (Number.isFinite(value) ? formatDistSpan(value, max, from, "", prefix, perHour, perUnit) : "");
      return renderInlineUnit(host, root, { display, origLabel, rows, active: to, op: "distance" });
    });

    define("speakeasy-temp", (host, root) => {
      const rawVal = host.getAttribute("value");
      const value = rawVal == null || rawVal.trim() === "" ? NaN : Number(rawVal);
      const rawMax = host.getAttribute("max");
      const max = rawMax == null || rawMax.trim() === "" ? NaN : Number(rawMax);
      const from = tempUnit(host.getAttribute("unit"));
      const rawPrec = host.getAttribute("precision");
      const precision = rawPrec != null && rawPrec.trim() !== ""
        ? Number(rawPrec)
        : (Number.isFinite(value) && Math.abs(value - Math.round(value)) > 1e-9) ||
            (Number.isFinite(max) && Math.abs(max - Math.round(max)) > 1e-9)
          ? 1 : 0;
      const prefix = host.getAttribute("prefix") || "";
      const original = host.getAttribute("original") || "";
      const auto = host.hasAttribute("data-auto");
      const to = (state && state.temperature) || "";
      let display = "";
      if (Number.isFinite(value)) {
        if (to) display = formatTempSpan(value, max, from, to, prefix, precision);
        else if (auto && original) display = original;
        else display = formatTempSpan(value, max, from, "", prefix, precision);
      } else if (original) {
        display = original;
      }
      const rows = Number.isFinite(value)
        ? ["F", "C"].map(code => ({ code, text: formatTempSpan(value, max, from, code, prefix, precision) }))
        : [];
      const origLabel = original || (Number.isFinite(value) ? formatTempSpan(value, max, from, "", prefix, precision) : "");
      return renderInlineUnit(host, root, { display, origLabel, rows, active: to, op: "temperature" });
    });
    define("speakeasy-currency", (host, root) => {
      const codes = currenciesFor(host);
      host.hidden = !codes.length;
      if (!codes.length) return [];
      const group = el("div", "seg");
      group.setAttribute("role", "radiogroup");
      group.setAttribute("aria-label", "Currency");
      const active = (state && state.currency) || "";
      for (const code of codes) {
        const on = active === code;
        const button = el("button", "cur" + (on ? " on" : ""), code);
        button.type = "button";
        button.setAttribute("role", "radio");
        button.setAttribute("aria-checked", String(on));
        button.title = on ? "Showing prices in " + code + " (click to show as listed)" : "Show prices in " + code;
        control(button, "click", root, () => {
          const next = on ? "" : code;
          for (const other of group.querySelectorAll(".cur")) {
            const selected = other === button && !on;
            other.classList.toggle("on", selected);
            other.setAttribute("aria-checked", String(selected));
          }
          post({ type: "trip", value: { op: "currency", value: next } });
        });
        group.append(button);
      }
      return [group];
    });
    // A page can build its cards from a script, so the one to show may connect after the request.
    function reveal(only) {
      if (!focus || !settled) return;
      for (const part of only ? [only] : parts) {
        const data = read(part);
        if (data.list !== focus.list || keyOf(data) !== focus.key) continue;
        focus = null;
        part.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
        part.setAttribute("data-speakeasy-focus", "");
        setTimeout(() => part.removeAttribute("data-speakeasy-focus"), 1800);
        return;
      }
    }
    addEventListener("DOMContentLoaded", () => {
      // The parser connects an element before its <li> extras exist.
      for (const part of parts) part.draw();
      // After the frame has restored the reader's scroll position, which would undo this one. Deferred
      // and module scripts run before this event, so a card they add waits for it too.
      setTimeout(() => {
        settled = true;
        reveal();
      }, 0);
    });
    return {
      price,
      distance,
      temp,
      lists: Object.freeze({
        get: () => first.then(() => JSON.parse(JSON.stringify(state ? state.lists : []))),
        onChange(callback) {
          if (typeof callback !== "function") throw new TypeError("Supply a change handler.");
          watchers.add(callback);
          return () => watchers.delete(callback);
        },
      }),
      receive(data) {
        if (data.type === "focus") {
          const wanted = focus = data.value;
          setTimeout(() => {
            if (focus === wanted) focus = null;
          }, 10000);
          return reveal();
        }
        const value = data.value;
        closeActiveTip();
        state = value && {
          currency: value.currency, distance: value.distance, temperature: value.temperature,
          rates: value.rates, trip: value.trip !== false,
          lists: (value.lists || []).map(list => ({ ...list, items: list.items.map(item => {
            const tally = Object.fromEntries(levels.map(([level]) => [level, []]));
            for (const [member, level] of Object.entries(item.votes)) {
              if (tally[level]) tally[level].push(value.members[member] || { id: member, name: "Member", avatar: null });
            }
            return { ...item, votes: tally, mine: item.votes[value.me] || null };
          }) })),
        };
        ready();
        for (const part of parts) part.draw();
        for (const watch of watchers) queueMicrotask(watch);
      },
    };
  })();
`;
