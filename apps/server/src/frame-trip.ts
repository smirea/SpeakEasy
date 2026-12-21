import { defaultCurrencies } from "@repo/shared";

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
:host(speakeasy-price){display:inline;font:inherit;color:inherit;font-variant-numeric:tabular-nums}
:host(speakeasy-currency){display:inline-flex;vertical-align:middle}
:host([data-speakeasy-focus]){outline:2px solid var(--accent);outline-offset:4px;border-radius:10px}
.votes{display:flex;flex-wrap:wrap;gap:4px;align-items:center}
.v{display:inline-flex;align-items:center;gap:5px;padding:4px 10px;border:1px solid transparent;border-radius:999px;background:transparent;color:var(--muted-foreground);font:560 12px/1.3 var(--font-sans,system-ui);cursor:pointer;transition:background-color .12s,color .12s,scale .15s}
.v:hover{background:var(--soft);color:var(--foreground)}
.v:active{scale:.94}
.v.voted{background:var(--soft);color:var(--foreground)}
.v.mine{background:var(--accent-soft);color:var(--accent);font-weight:640}
.v.no.mine{background:color-mix(in srgb,var(--danger) 15%,transparent);color:var(--danger)}
.face{display:inline-grid;place-items:center;width:16px;height:16px;border-radius:50%;overflow:hidden;background:var(--surface,var(--background));color:var(--foreground);font-size:9px;font-weight:700}
.face,.pin svg{pointer-events:none}.face img{width:100%;height:100%;object-fit:cover}
.state{padding:2px 8px;border-radius:999px;background:var(--accent-soft);color:var(--accent);font-size:11px;font-weight:650}
.state.backup{background:var(--soft);color:var(--muted-foreground)}
.row{display:flex;gap:14px;padding:10px 0}
.photo{width:116px;height:87px;flex:none;border-radius:9px;object-fit:cover;background:var(--soft)}
.body{flex:1;min-width:0;display:flex;flex-direction:column;gap:5px}
.head{display:flex;align-items:flex-start;justify-content:space-between;gap:10px}
.title{display:flex;align-items:center;gap:6px;min-width:0}
.name{min-width:0;overflow-wrap:anywhere;color:inherit;font:610 15px/1.3 var(--font-sans,system-ui);letter-spacing:-.015em;text-align:left}
button.name,.map{padding:0;border:0;background:none;cursor:pointer;font:inherit}
button.name:hover{color:var(--accent)}
.prices{flex:none;text-align:right;font-variant-numeric:tabular-nums;line-height:1.25}
.price-main{display:block;font-size:14.5px;font-weight:630;color:var(--foreground)}
.price-sub{display:block;font-size:11px;color:var(--muted-foreground)}
.meta{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;color:var(--muted-foreground);font-size:12.5px}
.star{color:var(--accent)}
.num{font-variant-numeric:tabular-nums}
.map{display:inline-flex;align-items:center;gap:4px;color:var(--muted-foreground);font-size:12.5px;transition:color .12s}
.map:hover{color:var(--accent)}
.facts{display:flex;flex-wrap:wrap;gap:2px 8px;color:var(--muted-foreground);font-size:12px}
.fact+.fact::before{content:"·";margin-right:8px;opacity:.55}
.foot{display:flex;align-items:flex-end;justify-content:space-between;gap:12px;margin-top:auto;padding-top:4px}
.note{margin:0;color:var(--muted-foreground);font-size:12px;line-height:1.4;text-align:right;max-width:34ch}
.seg{display:inline-flex;align-items:center;gap:2px;padding:3px;border-radius:10px;border:1px solid var(--border);background:var(--soft)}
.cur{padding:4px 8px;border:0;border-radius:7px;background:transparent;color:var(--muted-foreground);font:620 11.5px/1.2 var(--font-sans,system-ui);letter-spacing:.03em;cursor:pointer;transition:background-color .12s,color .12s,scale .14s}
.cur:hover{color:var(--foreground)}
.cur:active{scale:.94}
.cur.on{background:var(--background);color:var(--accent);box-shadow:0 1px 2px rgb(0 0 0 / .16)}
@media(max-width:460px){.row{flex-direction:column;gap:10px}.photo{width:100%;height:156px}.foot{flex-direction:column-reverse;align-items:flex-start;gap:6px}.note{text-align:left;max-width:none}}
@media(prefers-reduced-motion:reduce){*{transition:none!important}}
`.replace(/\n/g, "");

const pin = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 10c0 5-8 12-8 12s-8-7-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>';

/** Expects `post` in scope. Defines `trip` with `receive`, `lists` and `price`. */
export const tripScript = `
  const trip = (() => {
    let state = null, focus = null, settled = false, ready;
    const first = new Promise(resolve => { ready = resolve; });
    const watchers = new Set(), parts = new Set();
    const levels = [["must", "Must"], ["want", "Want"], ["willing", "Willing"], ["no", "No"]];
    const labels = { pick: "Pick", backup: "Backup", done: "Done" };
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
    function price(amount, currency) {
      amount = amount == null || String(amount).trim() === "" ? NaN : Number(amount);
      if (!Number.isFinite(amount)) return "";
      let code = typeof currency === "string" ? currency.trim().toUpperCase() : "";
      const rates = state && state.rates, to = state && state.currency;
      if (rates && to && code && to !== code && rates[code] && rates[to]) {
        amount = amount / rates[code] * rates[to];
        code = to;
      }
      const digits = { maximumFractionDigits: Math.abs(amount) >= 100 ? 0 : 2 };
      try {
        if (code) return new Intl.NumberFormat(undefined, { style: "currency", currency: code, ...digits }).format(amount);
      } catch {}
      return amount.toLocaleString(undefined, digits) + (code ? " " + code : "");
    }
    function currenciesFor(host) {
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
      } else node.textContent = Array.from(user.name.trim())[0] || "?";
      return node;
    }
    function open(root, node, href, label) {
      node.type = "button";
      if (label) node.setAttribute("aria-label", label);
      control(node, "click", root, () => post({ type: "open", value: href }));
      return node;
    }
    function votes(root, data) {
      const { list, item } = lookup(data);
      const box = el("div", "votes");
      box.hidden = !list || !data.name;
      if (box.hidden) return box;
      if (item && labels[item.state]) box.append(el("span", "state " + item.state, labels[item.state]));
      for (const [level, label] of levels) {
        const voters = item ? item.votes[level] : [];
        const mine = !!item && item.mine === level;
        const cls = "v " + level + (mine ? " mine" : voters.length ? " voted" : "");
        const button = el("button", cls, label);
        button.type = "button";
        button.setAttribute("aria-pressed", String(mine));
        if (voters.length) button.setAttribute("aria-label", label + ": " + voters.map(voter => voter.name).join(", "));
        for (const voter of voters) button.append(face(voter));
        control(button, "click", root, () => {
          // Answer the tap now. The synced tally replaces this a moment later.
          for (const other of box.querySelectorAll(".v")) other.classList.toggle("mine", other === button && !mine);
          // The key this element looks itself up by goes along, so both sides name the item alike
          // even when the server drops a malformed link.
          post({ type: "trip", value: { op: "vote", level: mine ? null : level, item: { ...data, key: keyOf(data) } } });
        });
        box.append(button);
      }
      return box;
    }
    // The root and the drawing function stay in this closure. A page reaches neither.
    function define(name, render) {
      customElements.define(name, class extends HTMLElement {
        #root;
        static observedAttributes = [
          "list", "key", "name", "href", "photo", "rating", "reviews", "price", "price-per-person",
          "currency", "place", "maps-url", "lat", "lng", "note", "amount", "currencies",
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
      title.append(data.href ? open(root, el("button", "name", data.name || data.href), data.href) : el("span", "name", data.name || ""));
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
      const mapHref = data.mapsUrl || (query ? "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(query) : "");
      if (data.rating !== undefined || mapHref) {
        const meta = el("div", "meta");
        if (data.rating !== undefined) {
          const rating = el("span", "num");
          rating.append(el("span", "star", "★ "), document.createTextNode(String(data.rating) + (data.reviews !== undefined ? " (" + data.reviews.toLocaleString() + ")" : "")));
          meta.append(rating);
        }
        if (mapHref) {
          const map = el("button", "map");
          map.innerHTML = ${JSON.stringify(pin)};
          map.append(document.createTextNode(data.place || "Map"));
          meta.append(open(root, map, mapHref, (data.place || data.name || "Location") + " in Google Maps"));
        }
        body.append(meta);
      }
      if (data.extras) {
        const facts = el("div", "facts");
        for (const [label, value] of data.extras) facts.append(el("span", "fact", label ? label + ": " + value : value));
        body.append(facts);
      }
      const foot = el("div", "foot");
      foot.append(votes(root, data));
      if (data.note) foot.append(el("p", "note", data.note));
      body.append(foot);
      row.append(body);
      return [row];
    });
    define("speakeasy-price", host => [document.createTextNode(price(host.getAttribute("amount"), host.getAttribute("currency")))]);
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
        state = value && {
          currency: value.currency, rates: value.rates,
          lists: value.lists.map(list => ({ ...list, items: list.items.map(item => {
            const tally = { must: [], want: [], willing: [], no: [] };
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
