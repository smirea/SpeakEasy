import { defaultCurrencies, detailSpecs, voteLabels, voteLevels, voteScaleStyle } from "@repo/shared";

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
:host(speakeasy-price),:host(speakeasy-distance),:host(speakeasy-temp),:host(speakeasy-field){display:inline;font:inherit;color:inherit;font-variant-numeric:tabular-nums}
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
.votes[hidden],.vote-bar[hidden]{display:none}
.vote-bar{display:flex;align-items:flex-start;gap:6px}
.vote-bar .state{margin-top:5px}
.vote-bar .vote-scale{flex:1 1 0}
.face{align-items:center;justify-content:center;width:20px;height:20px;overflow:hidden;background:var(--background,var(--surface));color:var(--foreground);font:750 12px/1 var(--font-sans,system-ui);box-shadow:0 0 0 2px var(--background,var(--surface))}
.face.me{box-shadow:0 0 0 2px var(--tone)}
.pin svg{pointer-events:none}.spot,.spot *,.level{pointer-events:none}.face img{width:100%;height:100%;object-fit:cover}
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
.when{display:flex;flex-wrap:wrap;gap:2px 12px;padding-bottom:6px;font:560 12.5px/1.4 var(--font-sans,system-ui);font-variant-numeric:tabular-nums}
.status{color:var(--muted-foreground);font-weight:480}
.status.confirmed{color:var(--accent);font-weight:620}
.day{padding:12px 0;border-top:1px solid var(--border,var(--line))}
.day:first-child{border-top:0;padding-top:0}
.day-head{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 10px;font:640 14.5px/1.35 var(--font-sans,system-ui);letter-spacing:-.01em}
.plans{margin:6px 0 0;padding:0;list-style:none}
.plan{display:grid;grid-template-columns:84px minmax(0,1fr) auto;gap:10px;align-items:baseline;padding:4px 0;font-size:13.5px}
.plan .time{color:var(--muted-foreground);font-variant-numeric:tabular-nums;font-size:12.5px}
.plan .what{overflow-wrap:anywhere}
.quiet{color:var(--muted-foreground);font-weight:480;font-size:12.5px}
.missing{color:var(--muted-foreground);font-size:12px;font-style:italic}
.seg{display:inline-flex;align-items:center;gap:2px;padding:3px;border-radius:10px;border:1px solid var(--border);background:var(--soft)}
.cur{padding:4px 8px;border:0;border-radius:7px;background:transparent;color:var(--muted-foreground);font:620 11.5px/1.2 var(--font-sans,system-ui);letter-spacing:.03em;cursor:pointer;transition:background-color .12s,color .12s,scale .14s}
.cur:hover{color:var(--foreground)}
.cur:active{scale:.94}
.cur.on{background:var(--background);color:var(--accent);box-shadow:0 1px 2px rgb(0 0 0 / .16)}
@container item (max-width:460px){.row{flex-direction:column;gap:10px}.photo{width:100%;height:156px}}
@container votes (max-width:270px){.vote-bar{flex-direction:column;align-items:stretch;gap:4px}.vote-bar .state{align-self:flex-start;margin-top:0}.vote-bar .vote-scale{flex:none}}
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
    const specs = ${JSON.stringify(Object.entries(detailSpecs).map(([key, { label, kind }]) => [key, key.replace(/[A-Z]/g, letter => "-" + letter.toLowerCase()), label, kind]))};
    const defaultCurrencies = ${JSON.stringify(defaultCurrencies)};
    const apply = Reflect.apply, getter = (owner, name) => Object.getOwnPropertyDescriptor(owner.prototype, name).get;
    const listen = EventTarget.prototype.addEventListener, create = Document.prototype.createElement;
    const attach = Element.prototype.attachShadow, fill = DocumentFragment.prototype.replaceChildren;
    const rootOf = Node.prototype.getRootNode, targetOf = getter(Event, "target");
    const control = (node, type, root, act) => apply(listen, node, [type, event => {
      if (event.isTrusted && apply(targetOf, event, []) === node && apply(rootOf, node, []) === root) act();
    }]);
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(${JSON.stringify(voteScaleStyle + style)});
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
      const currency = attr("currency"), details = {}, facts = [];
      for (const [key, name, label, kind] of specs) {
        const text = attr(name);
        if (text === undefined) continue;
        if (kind === "days") {
          details[key] = text.toLowerCase().split(/[ ,]+/).filter(Boolean).map(day => day.slice(0, 3));
          facts.push([label, details[key].map(day => day[0].toUpperCase() + day.slice(1)).join(", ")]);
        } else {
          details[key] = kind === "number" || kind === "minutes" ? num(name) : text;
          facts.push([label, kind === "minutes" ? text + " min" : text]);
        }
      }
      const data = {
        // A name longer than the server takes is cut here, so the vote still goes through.
        list: attr("list"), key: attr("key"), name: (attr("name") || "").slice(0, 120).trim() || undefined,
        href: attr("href"), photo: attr("photo"), rating: num("rating"), reviews: num("reviews"),
        price: num("price"), pricePerPerson: num("price-per-person"), currency: currency && currency.toUpperCase(),
        place: attr("place"), mapsUrl: attr("maps-url"), lat: num("lat"), lng: num("lng"),
        note: attr("note"), extras: extras.length ? extras : undefined, type: attr("type"),
        details: Object.keys(details).length ? details : undefined,
      };
      const itemAttr = attr("item");
      const { list, item } = lookup(data, itemAttr);
      // Once people share an item, every place that shows it reads the same one. The markup only described a candidate.
      if (item) return { data: { ...item, list: list && list.id }, facts: item.facts, list, item };
      return { data, facts: [...facts, ...extras], list, missing: itemAttr ? "item" : data.list && !list ? "list" : "" };
    }
    function lookup(data, id) {
      if (id) {
        const list = state && state.lists.find(entry => entry.items.some(item => item.id === id));
        return { list, item: state && (list ? list.items : state.unlisted).find(item => item.id === id) };
      }
      const list = state && state.lists.find(entry => entry.id === data.list);
      const k = keyOf(data);
      if (list) return { list, item: list.items.find(entry => entry.key === k) };
      // If a list was merged and deleted after items were moved out, keep older cards wired to the moved item.
      if (state && k) {
        const hits = state.lists.flatMap(entry => entry.items.filter(item => item.key === k).map(item => ({ list: entry, item })));
        if (hits.length === 1) return hits[0];
      }
      return { list: undefined, item: undefined };
    }
    const status = confirmed => el("span", "status" + (confirmed ? " confirmed" : ""), confirmed ? "Confirmed" : "Tentative");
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
    // Built once per element and then updated in place, so a vote moves instead of redrawing, and focus stays put.
    function votes(root, { data, list, item, missing }, memo) {
      if (!memo.box) {
        const box = memo.box = el("div", "votes"), bar = memo.bar = el("div", "vote-bar"), scale = memo.scale = el("div", "vote-scale");
        memo.badge = el("span");
        memo.when = el("div");
        memo.missing = el("div", "missing");
        memo.at = {};
        scale.setAttribute("role", "group");
        memo.stops = levels.map(([level, label]) => {
          const button = el("button"), spot = el("span", "spot"), name = el("span", "level", label);
          button.type = "button";
          button.append(spot, name);
          control(button, "click", root, () => {
            const next = memo.mine === level ? null : level, me = state.members[state.me] || { id: state.me, name: "You", avatar: null };
            // Answer the tap now. The synced tally replaces this a moment later.
            const tally = Object.fromEntries(levels.map(([key]) => [key, memo.tally[key].filter(voter => voter.id !== me.id)]));
            if (next) tally[next].push(me);
            memo.tapped = { level, motion: next ? " cast" : " cleared" };
            paint(memo, tally, next);
            // The key this element looks itself up by goes along, so both sides name the item alike
            // even when the server drops a malformed link.
            post({ type: "trip", value: { op: "vote", level: next, item: memo.named } });
          });
          scale.append(button);
          return { button, spot };
        });
        apply(listen, scale, ["pointerleave", () => {
          memo.tapped = null;
          for (const { button } of memo.stops) button.classList.remove("cast", "cleared");
        }]);
        const bead = el("span", "bead");
        bead.setAttribute("aria-hidden", "true");
        scale.append(bead);
        bar.append(scale);
        box.append(memo.when, bar);
      }
      memo.named = item ? { list: list && list.id, name: item.name, key: item.key } : { ...data, key: keyOf(data) };
      const when = item ? item.when : [], dates = JSON.stringify(when);
      if (memo.dates !== dates) {
        memo.dates = dates;
        memo.when.replaceChildren(...when.map(plan => {
          const line = el("div", "when");
          line.append(el("span", "", plan.text), status(plan.confirmed));
          return line;
        }));
      }
      const dangling = !!(state && state.trip && !list && !item && missing);
      if (dangling) {
        memo.missing.textContent = missing === "item" ? "Item no longer exists" : "List no longer exists";
        if (!memo.missing.parentNode) memo.box.append(memo.missing);
      } else {
        memo.missing.remove();
      }
      memo.box.hidden = !dangling && (!data.name || (!list && !when.length));
      memo.bar.hidden = !list || !data.name;
      if (!list || !data.name) return memo.box;
      const badge = item && item.done ? ["done", "Done"] : item && labels[item.state] ? [item.state, labels[item.state]] : null;
      if (badge) {
        memo.badge.className = "state " + badge[0];
        memo.badge.textContent = badge[1];
        memo.bar.append(memo.badge);
      } else memo.badge.remove();
      memo.scale.setAttribute("aria-label", "Your vote on " + data.name);
      paint(memo, item ? item.votes : Object.fromEntries(levels.map(([level]) => [level, []])), item ? item.mine : null);
      return memo.box;
    }
    function paint(memo, tally, mine) {
      const last = levels.length - 1, place = mine ? levels.findIndex(([level]) => level === mine) : 0;
      const at = {};
      memo.tally = tally;
      memo.mine = mine;
      memo.scale.classList.toggle("vetoed", mine === "no");
      memo.scale.style.setProperty("--rest", String(mine ? place : last / 2));
      memo.scale.style.setProperty("--reach", String(place / last));
      memo.stops.forEach(({ button, spot }, index) => {
        const [level, label] = levels[index];
        const voters = [...tally[level]].sort((a, b) => Number(b.id === state.me) - Number(a.id === state.me));
        const names = voters.map(voter => voter.name).join(", ");
        button.className = "stop " + level + (mine === level ? " mine" : "") + (voters.length ? " voted" : "")
          + (index < place ? " reached" : "") + (memo.tapped && memo.tapped.level === level ? memo.tapped.motion : "");
        button.setAttribute("aria-pressed", String(mine === level));
        button.setAttribute("aria-label", label + (names ? ": " + names : ""));
        button.title = names;
        for (const voter of voters) at[voter.id] = index;
        const drawn = JSON.stringify(voters);
        if (spot.drawn === drawn) return;
        spot.drawn = drawn;
        const shown = voters.length > 3 ? voters.slice(0, 2) : voters;
        const nodes = shown.map(voter => {
          const node = face(voter);
          if (voter.id === state.me) node.classList.add("me");
          // A picture slides over from the stop it stood at.
          if (memo.at[voter.id] !== undefined && memo.at[voter.id] !== index) {
            node.animate({ translate: [(memo.at[voter.id] - index) * 20 + "cqi 0", "0 0"] }, { duration: 200, easing: "cubic-bezier(.2,.8,.22,1)" });
          }
          return node;
        });
        if (voters.length > shown.length) nodes.push(el("small", "extra", "+" + (voters.length - shown.length)));
        spot.replaceChildren(el("i", "dot"), ...nodes);
      });
      memo.at = at;
    }
    // The root and the drawing function stay in this closure. A page reaches neither.
    function define(name, render) {
      customElements.define(name, class extends HTMLElement {
        #root;
        // What an element keeps between drawings. One that updated itself in place draws nothing new.
        #memo = {};
        static observedAttributes = [
          "item", "from", "to", "type", ...specs.map(spec => spec[1]), "list", "key", "name", "href", "photo", "rating", "reviews", "price", "price-per-person",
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
          const next = render(this, this.#root, this.#memo);
          if (next) apply(fill, this.#root, next);
        }
      });
    }
    define("speakeasy-vote", (host, root, memo) => {
      const isNew = !memo.box, box = votes(root, read(host), memo);
      return isNew ? [box] : null;
    });
    define("speakeasy-item", (host, root, memo) => {
      const shown = read(host), { data, facts: details } = shown;
      const total = data.price !== undefined ? price(data.price, data.currency) : "";
      const perPerson = data.pricePerPerson !== undefined ? price(data.pricePerPerson, data.currency) : "";
      // Votes, status and dates update themselves in place, so they are no reason to draw the rest again.
      const about = { ...data, votes: 0, mine: 0, state: 0, done: 0, when: 0, plans: 0 };
      const drawn = JSON.stringify([about, details, total, perPerson]), box = votes(root, shown, memo);
      if (memo.drawn === drawn) return null;
      memo.drawn = drawn;
      const row = el("article", "row"), body = el("div", "body");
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
      if (details.length) {
        const facts = el("div", "facts");
        for (const [label, value] of details) facts.append(el("span", "fact", label ? label + ": " + value : value));
        body.append(facts);
      }
      const foot = el("div", "foot");
      if (data.note) foot.append(el("p", "note", data.note));
      foot.append(box);
      body.append(foot);
      row.append(body);
      return [row];
    });
    define("speakeasy-itinerary", host => {
      const from = host.getAttribute("from") || "", to = host.getAttribute("to") || "9999";
      const days = ((state && state.days) || []).filter(day => from <= day.date && day.date <= to);
      const nodes = days.map(day => {
        const node = el("section", "day"), head = el("div", "day-head"), plans = el("ul", "plans");
        head.append(el("span", "", day.title));
        if (day.cities.length) head.append(el("span", "quiet", day.cities.join(" → ")));
        for (const row of day.rows) {
          const line = el("li", "plan"), what = el("span", "what", row.name);
          if (row.options) what.append(el("span", "quiet", " or " + row.options + " other" + (row.options > 1 ? "s" : "")));
          line.append(el("span", "time", [row.label, row.time].filter(Boolean).join(" ")), what, status(row.confirmed));
          plans.append(line);
        }
        node.append(head, day.rows.length ? plans : el("div", "quiet", "Nothing scheduled"));
        return node;
      });
      return nodes.length || !state ? nodes : [el("div", "quiet", "Nothing scheduled yet")];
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

    function bindHost(host) {
      const attr = name => (host.getAttribute(name) || "").trim() || undefined;
      const itemId = attr("item"), list = attr("list");
      if (!itemId && !list) return null;
      return lookup({ list, key: attr("key"), href: attr("href"), name: attr("name") }, itemId).item || null;
    }

    function renderPriceValue(host, root, amount, max, from, prefix, unit, original, auto) {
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
    }

    define("speakeasy-price", (host, root) => {
      const live = bindHost(host);
      const perPerson = host.hasAttribute("per-person");
      const liveAmount = live && (perPerson ? live.pricePerPerson : (live.price != null ? live.price : live.pricePerPerson));
      const rawAmount = host.getAttribute("amount");
      const amount = typeof liveAmount === "number" ? liveAmount : (rawAmount == null || rawAmount.trim() === "" ? NaN : Number(rawAmount));
      const rawMax = host.getAttribute("max");
      const max = typeof liveAmount === "number" ? NaN : (rawMax == null || rawMax.trim() === "" ? NaN : Number(rawMax));
      const from = ((typeof liveAmount === "number" && live.currency) || host.getAttribute("currency") || "").trim().toUpperCase();
      const prefix = host.getAttribute("prefix") || "";
      const unit = host.getAttribute("unit") || "";
      const original = typeof liveAmount === "number" ? "" : (host.getAttribute("original") || "");
      const auto = typeof liveAmount !== "number" && host.hasAttribute("data-auto");
      return renderPriceValue(host, root, amount, max, from, prefix, unit, original, auto);
    });

    define("speakeasy-field", (host, root) => {
      const live = bindHost(host);
      const rawField = (host.getAttribute("field") || "").trim();
      const field = rawField.replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
      const fallback = () => [el("slot")];
      if (!live || !field) return fallback();
      if (field === "price" || field === "pricePerPerson") {
        const value = field === "pricePerPerson" ? live.pricePerPerson : live.price;
        if (typeof value !== "number") return fallback();
        const from = (live.currency || host.getAttribute("currency") || "").trim().toUpperCase();
        return renderPriceValue(host, root, value, NaN, from, host.getAttribute("prefix") || "", host.getAttribute("unit") || "", "", false);
      }
      let text = "";
      if (field === "state") text = live.done ? "Done" : (labels[live.state] || "Idea");
      else if (field === "reviews" && typeof live.reviews === "number") text = live.reviews.toLocaleString("en-US");
      else if (field === "rating" && typeof live.rating === "number") text = String(live.rating);
      else if (field === "name" || field === "place" || field === "note" || field === "href") text = live[field] ? String(live[field]) : "";
      else if (live.details && live.details[field] != null) {
        const val = live.details[field];
        text = Array.isArray(val) ? val.map(d => d[0].toUpperCase() + d.slice(1)).join(", ") : String(val);
      }
      return text ? [document.createTextNode(text)] : fallback();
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
        const { data } = read(part);
        if (data.list !== focus.list || keyOf(data) !== focus.key) continue;
        focus = null;
        part.scrollIntoView({ block: "center", behavior: "smooth" });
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
      itinerary: Object.freeze({ get: () => first.then(() => JSON.parse(JSON.stringify((state && state.days) || []))) }),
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
        // An app from before the itinerary sends neither facts nor dates. Booking numbers never go further than here.
        const present = ({ plans, ...item }) => ({ ...item, facts: item.facts || item.extras || [], when: item.when || [] });
        state = value && {
          me: value.me, members: value.members || {},
          currency: value.currency, distance: value.distance, temperature: value.temperature,
          rates: value.rates, trip: value.trip !== false,
          unlisted: (value.unlisted || []).map(present), days: value.days || [],
          lists: (value.lists || []).map(list => ({ ...list, items: list.items.map(item => {
            const tally = Object.fromEntries(levels.map(([level]) => [level, []]));
            for (const [member, level] of Object.entries(item.votes)) {
              if (tally[level]) tally[level].push(value.members[member] || { id: member, name: "Member", avatar: null });
            }
            return { ...present(item), votes: tally, mine: item.votes[value.me] || null };
          }) })),
        };
        ready();
        for (const part of parts) part.draw();
        for (const watch of watchers) queueMicrotask(watch);
      },
    };
  })();
`;
