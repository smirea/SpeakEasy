// The list and price elements every card and page gets. They run inside the frame bootstrap, so they
// share its private port: authored scripts can read the lists but only a real tap can vote.
// Authored scripts run before the elements draw and may replace any DOM method, so a control never
// trusts the page's DOM. It acts only on a trusted event whose target is the control itself while
// the control sits in its element's own closed root, checked with functions captured here. One tap
// can therefore reach one control at most, whatever a page does to creation, listeners or events.
// A page can still dress a control up as something else, as any page can. It can't press it.
// Keep this plain JavaScript free of backticks, backslashes and "${" so it survives the template literal.

const style = `
:host{display:block;font:13px/1.4 var(--font-sans,system-ui);color:var(--foreground,CanvasText)}
:host([hidden]){display:none}
:host(speakeasy-price){display:inline;font:inherit;color:inherit}
:host(speakeasy-currency){display:inline-block}
:host([data-speakeasy-focus]){outline:2px solid var(--accent);outline-offset:3px;border-radius:12px}
.votes{display:flex;flex-wrap:wrap;gap:4px;align-items:center}
.v{display:inline-flex;align-items:center;gap:4px;padding:3px 9px;border:1px solid var(--border);border-radius:999px;background:transparent;color:var(--muted-foreground);font:600 12px/1.3 var(--font-sans,system-ui);cursor:pointer;transition:background-color .12s,border-color .12s,color .12s,scale .15s}
.v:hover{background:var(--soft);color:var(--foreground)}
.v:active{scale:.94}
.v.mine{border-color:var(--accent);background:var(--accent-soft);color:var(--accent)}
.v.no.mine{border-color:var(--danger);background:transparent;color:var(--danger)}
.face{display:inline-grid;place-items:center;width:16px;height:16px;border-radius:50%;overflow:hidden;background:var(--soft);color:var(--foreground);font-size:9px;font-weight:700}
.face,.pin svg{pointer-events:none}.face img{width:100%;height:100%;object-fit:cover}
.state{padding:2px 8px;border-radius:999px;border:1px solid var(--accent);background:var(--accent);color:var(--primary-foreground);font-size:11px;font-weight:700}
.state.backup{border-color:var(--border);background:transparent;color:var(--muted-foreground)}
.card{display:flex;gap:10px;padding:10px;border:1px solid var(--border);border-radius:12px;background:var(--background)}
.photo{width:64px;height:64px;flex:none;border-radius:8px;object-fit:cover}
.body{flex:1;min-width:0;display:flex;flex-direction:column;gap:5px}
.title{display:flex;align-items:center;gap:6px}
.name{min-width:0;overflow-wrap:anywhere;color:inherit;font:650 14px/1.3 var(--font-sans,system-ui);text-align:left}
button.name,.pin{padding:0;border:0;background:none;cursor:pointer}
button.name:hover{color:var(--accent);text-decoration:underline}
.pin{display:inline-grid;flex:none;color:var(--muted-foreground)}
.pin:hover{color:var(--accent)}
.meta,.note,.extras{margin:0;color:var(--muted-foreground);font-size:12px}
.extras{padding-left:16px}
select{padding:4px 6px;border:1px solid var(--border);border-radius:8px;background:var(--background);color:inherit;font:inherit}
@media(prefers-reduced-motion:reduce){*{transition:none!important}}
`.replace(/\n/g, "");

const pin = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 10c0 5-8 12-8 12s-8-7-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>';

/** Expects `post` in scope. Defines `trip` with `receive`, `lists` and `price`. */
export const tripScript = `
  const trip = (() => {
    let state = null, focus = null, settled = false, ready;
    const first = new Promise(resolve => { ready = resolve; });
    const watchers = new Set(), parts = new Set();
    const levels = [["must", "Must"], ["want", "Want"], ["willing", "Willing"], ["no", "No"]];
    const labels = { pick: "Pick", backup: "Backup", done: "Done" };
    const apply = Reflect.apply, getter = (owner, name) => Object.getOwnPropertyDescriptor(owner.prototype, name).get;
    const listen = EventTarget.prototype.addEventListener, create = Document.prototype.createElement;
    const attach = Element.prototype.attachShadow, fill = DocumentFragment.prototype.replaceChildren;
    const rootOf = Node.prototype.getRootNode, targetOf = getter(Event, "target"), valueOf = getter(HTMLSelectElement, "value");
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
        list: attr("list"), key: attr("key"), name: (attr("name") || "").slice(0, 120).trim() || undefined, href: attr("href"), photo: attr("photo"),
        rating: num("rating"), reviews: num("reviews"), price: num("price"), currency: currency && currency.toUpperCase(),
        place: attr("place"), lat: num("lat"), lng: num("lng"), note: attr("note"), extras: extras.length ? extras : undefined,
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
        const button = el("button", "v " + level + (mine ? " mine" : ""), label);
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
        static observedAttributes = ["list", "key", "name", "href", "photo", "rating", "reviews", "price", "currency", "place", "lat", "lng", "note", "amount"];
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
      const data = read(host), card = el("article", "card"), body = el("div", "body"), title = el("div", "title");
      if (data.photo && data.photo.toLowerCase().startsWith("https://")) {
        const image = el("img", "photo");
        image.src = data.photo;
        image.alt = "";
        image.loading = "lazy";
        card.append(image);
      }
      title.append(data.href ? open(root, el("button", "name", data.name || data.href), data.href) : el("span", "name", data.name || ""));
      const where = data.lat !== undefined && data.lng !== undefined ? data.lat + "," + data.lng : data.place;
      if (where) {
        const map = el("button", "pin");
        map.innerHTML = ${JSON.stringify(pin)};
        title.append(open(root, map, "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(where), "Open in Google Maps"));
      }
      body.append(title);
      const meta = [];
      if (data.rating !== undefined) meta.push("★ " + data.rating + (data.reviews !== undefined ? " (" + data.reviews.toLocaleString() + ")" : ""));
      if (data.price !== undefined) meta.push(price(data.price, data.currency));
      if (data.place) meta.push(data.place);
      if (meta.length) body.append(el("div", "meta", meta.join(" · ")));
      if (data.extras) {
        const list = el("ul", "extras");
        for (const [label, value] of data.extras) list.append(el("li", "", label ? label + ": " + value : value));
        body.append(list);
      }
      if (data.note) body.append(el("p", "note", data.note));
      body.append(votes(root, data));
      card.append(body);
      return [card];
    });
    define("speakeasy-price", host => [document.createTextNode(price(host.getAttribute("amount"), host.getAttribute("currency")))]);
    define("speakeasy-currency", (host, root) => {
      const rates = state && state.rates;
      host.hidden = !rates;
      if (!rates) return [];
      const select = el("select");
      select.setAttribute("aria-label", "Currency");
      select.append(new Option("As listed", ""));
      for (const code of Object.keys(rates).sort()) select.append(new Option(code, code));
      select.value = state.currency || "";
      control(select, "change", root, () => post({ type: "trip", value: { op: "currency", value: apply(valueOf, select, []) } }));
      return [select];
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
