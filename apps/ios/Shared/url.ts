// JavaScriptCore has the language but none of the web's own classes. The shared code only reads web addresses, so this
// covers http, https and paths resolved against an http origin.
class NativeURL {
  protocol: string;
  username = "";
  password = "";
  host: string;
  pathname: string;
  search: string;
  hash: string;

  constructor(input: string, base?: string) {
    const text = String(input).trim();
    const absolute = /^(https?):\/\/([^/?#\s]+)([^?#]*)(\?[^#]*)?(#.*)?$/i.exec(text);
    if (!absolute) {
      if (!base || /^[a-z][a-z0-9+.-]*:/i.test(text)) throw new TypeError("Invalid URL");
      const root = new NativeURL(base);
      const [, path = "", search = "", hash = ""] = /^([^?#]*)(\?[^#]*)?(#.*)?$/.exec(text)!;
      this.protocol = root.protocol;
      this.host = root.host;
      this.pathname = !path ? root.pathname : path.startsWith("/") ? path : root.pathname.replace(/[^/]*$/, "") + path;
      this.search = search === "?" ? "" : search;
      this.hash = hash;
      return;
    }
    const [, scheme, authority, path, search = "", hash = ""] = absolute;
    this.protocol = scheme.toLowerCase() + ":";
    const at = authority.lastIndexOf("@");
    if (at >= 0) [this.username, this.password = ""] = authority.slice(0, at).split(":");
    const port = this.protocol === "https:" ? ":443" : ":80";
    const host = authority.slice(at + 1).toLowerCase();
    this.host = host.endsWith(port) ? host.slice(0, -port.length) : host;
    if (!this.host || /[\\^|<>"]/.test(this.host)) throw new TypeError("Invalid URL");
    this.pathname = (path || "/").replace(/ /g, "%20");
    this.search = search === "?" ? "" : search.replace(/ /g, "%20");
    this.hash = hash === "#" ? "" : hash;
  }

  static canParse(input: string, base?: string) {
    try {
      return !!new NativeURL(input, base);
    } catch {
      return false;
    }
  }
  get hostname() {
    return this.host.replace(/:\d+$/, "");
  }
  get origin() {
    return `${this.protocol}//${this.host}`;
  }
  get href() {
    const user = this.username && `${this.username}${this.password && ":" + this.password}@`;
    return `${this.protocol}//${user}${this.host}${this.pathname}${this.search}${this.hash}`;
  }
  get searchParams() {
    const pairs = this.search.slice(1).split("&").filter(Boolean).map(pair => {
      const cut = pair.indexOf("=");
      const read = (part: string) => {
        const text = part.replace(/\+/g, " ");
        try {
          return decodeURIComponent(text);
        } catch {
          return text;
        }
      };
      return cut < 0 ? [read(pair), ""] : [read(pair.slice(0, cut)), read(pair.slice(cut + 1))];
    });
    return { get: (name: string) => pairs.find(([key]) => key === name)?.[1] ?? null };
  }
  toString() {
    return this.href;
  }
}

globalThis.URL ??= NativeURL as unknown as typeof URL;
