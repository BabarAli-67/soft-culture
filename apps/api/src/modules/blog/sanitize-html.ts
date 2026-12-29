/**
 * A short allowlist-based HTML cleaner. The admin editor sends
 * formatted HTML; this strips anything not on the list before saving, so a
 * post with harmful markup (scripts, inline events, data URLs, iframes) is
 * refused.
 *
 * It is deliberately small: we parse with a hand-rolled walker, not a real
 * parser, so there is nothing clever an attacker can trick into running code.
 */

const ALLOWED_TAGS = new Set([
  "p", "br", "strong", "em", "u", "s",
  "h1", "h2", "h3", "h4",
  "ul", "ol", "li",
  "blockquote", "a",
  "figure", "figcaption",
]);

const ALLOWED_ATTRS: Record<string, readonly string[]> = {
  a: ["href", "title", "rel", "target"],
};

const SAFE_URL = /^(https?:|mailto:|tel:|\/)/i;

function decodeEntities(input: string): string {
  return input
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function encodeText(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function encodeAttr(input: string): string {
  return encodeText(input);
}

/** True when the URL points somewhere a browser can navigate safely. */
function safeHref(raw: string): string | null {
  const value = decodeEntities(raw).trim();
  if (!SAFE_URL.test(value)) return null;
  // Explicitly refuse javascript:, data:, vbscript: — SAFE_URL rejects them, but
  // double-check in case of whitespace or control characters a stripper missed.
  if (/[\u0000-\u001f]/.test(value)) return null;
  return value;
}

interface Token {
  kind: "open" | "close" | "text";
  tag?: string;
  attrs?: Record<string, string>;
  selfClose?: boolean;
  text?: string;
}

function tokenize(html: string): Token[] {
  const tokens: Token[] = [];
  const pattern = /<!--[\s\S]*?-->|<\/?([a-zA-Z][a-zA-Z0-9]*)([^>]*?)\/?>/g;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(html)) !== null) {
    if (match.index > last) {
      tokens.push({ kind: "text", text: html.slice(last, match.index) });
    }
    last = match.index + match[0].length;
    if (match[0].startsWith("<!--")) continue;
    const name = (match[1] ?? "").toLowerCase();
    const isClose = match[0].startsWith("</");
    if (isClose) {
      tokens.push({ kind: "close", tag: name });
      continue;
    }
    const selfClose = match[0].endsWith("/>");
    const attrs: Record<string, string> = {};
    const attrSource = match[2] ?? "";
    const attrPattern = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
    let attrMatch: RegExpExecArray | null;
    while ((attrMatch = attrPattern.exec(attrSource)) !== null) {
      const key = attrMatch[1]?.toLowerCase() ?? "";
      const value = attrMatch[2] ?? attrMatch[3] ?? attrMatch[4] ?? "";
      attrs[key] = value;
    }
    tokens.push({ kind: "open", tag: name, attrs, selfClose });
  }
  if (last < html.length) tokens.push({ kind: "text", text: html.slice(last) });
  return tokens;
}

export function sanitizeHtml(input: string): string {
  const tokens = tokenize(input);
  const out: string[] = [];
  const stack: string[] = [];

  for (const token of tokens) {
    if (token.kind === "text") {
      out.push(encodeText(decodeEntities(token.text ?? "")));
      continue;
    }
    const tag = token.tag ?? "";
    if (!ALLOWED_TAGS.has(tag)) continue;

    if (token.kind === "open") {
      const allowed = ALLOWED_ATTRS[tag] ?? [];
      const safeAttrs: string[] = [];
      for (const [key, raw] of Object.entries(token.attrs ?? {})) {
        if (!allowed.includes(key)) continue;
        if (key.startsWith("on")) continue;
        let value = raw;
        if (key === "href") {
          const checked = safeHref(value);
          if (!checked) continue;
          value = checked;
        }
        safeAttrs.push(`${key}="${encodeAttr(value)}"`);
      }
      if (tag === "a") safeAttrs.push('rel="noopener noreferrer"');
      out.push(`<${tag}${safeAttrs.length ? " " + safeAttrs.join(" ") : ""}>`);
      if (!token.selfClose && tag !== "br") stack.push(tag);
    } else if (token.kind === "close") {
      const at = stack.lastIndexOf(tag);
      if (at < 0) continue;
      for (let i = stack.length - 1; i >= at; i--) {
        out.push(`</${stack[i]}>`);
      }
      stack.length = at;
    }
  }
  while (stack.length > 0) out.push(`</${stack.pop()}>`);
  return out.join("");
}
