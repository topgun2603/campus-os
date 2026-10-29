/**
 * A text lesson's body, made safe to keep and to show (S4-API-31).
 *
 * The body is Markdown - headings, lists, tables, emphasis, links, code and
 * LaTeX formulas between dollar signs - and a reader renders it with raw HTML
 * switched off. This is the floor beneath that: what is kept is already what
 * a reader may see, whichever reader it is.
 *
 * - **No HTML.** Tags of HTML's own elements and comments are removed, so a
 *   <script>, an <iframe> or an onerror= never reaches a page that forgets
 *   to switch HTML off. Maths and code are left exactly as written - "x<y"
 *   in a formula is not a tag - and so is a "<" that names no element.
 * - **Pictures are the lesson's own.** An image is kept only when it names
 *   one of this lesson's uploads as image:<id>. A remote picture is a request
 *   to somebody else's server from every learner's browser - a tracker - and
 *   is dropped, its alt text kept as words.
 * - **Links go to the web.** http, https and mailto stay; javascript:, data:
 *   and anything else become their text.
 *
 * Pure, so the rule is tested on its own against awkward input.
 */

export const MAX_BODY_CHARS = 100_000;

export interface SanitisedBody {
  body: string;
  wordCount: number;
  /** What was taken out, for the audit row and the author's notice. */
  removed: { html: number; images: number; links: number };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** HTML's elements, the dangerous ones among them: a tag is one of these. */
const ELEMENTS = [
  'a', 'abbr', 'address', 'area', 'article', 'aside', 'audio', 'b', 'base', 'bdi', 'bdo', 'blockquote', 'body', 'br',
  'button', 'canvas', 'caption', 'cite', 'code', 'col', 'colgroup', 'data', 'datalist', 'dd', 'del', 'details', 'dfn',
  'dialog', 'div', 'dl', 'dt', 'em', 'embed', 'fieldset', 'figcaption', 'figure', 'font', 'footer', 'form', 'frame',
  'frameset', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'head', 'header', 'hr', 'html', 'i', 'iframe', 'img', 'input', 'ins',
  'kbd', 'label', 'legend', 'li', 'link', 'main', 'map', 'mark', 'marquee', 'math', 'menu', 'meta', 'meter', 'nav',
  'noscript', 'object', 'ol', 'optgroup', 'option', 'output', 'p', 'param', 'picture', 'pre', 'progress', 'q', 's',
  'samp', 'script', 'section', 'select', 'slot', 'small', 'source', 'span', 'strong', 'style', 'sub', 'summary', 'sup',
  'svg', 'table', 'tbody', 'td', 'template', 'textarea', 'tfoot', 'th', 'thead', 'time', 'title', 'tr', 'track', 'u',
  'ul', 'var', 'video', 'wbr',
];
const TAG = new RegExp(String.raw`<\/?(?:${ELEMENTS.join('|')})(?=[\s/>])[^<>]*>`, 'gi');

/** Maths ($$..$$, $..$) and code (fenced, inline): kept exactly as written. */
const PROTECTED = /(```[\s\S]*?```|`[^`\n]*`|\$\$[\s\S]*?\$\$|\$[^$\n]+\$)/g;

/** The image ids a body names, as image:<id>. */
export function imageRefs(body: string): string[] {
  const out: string[] = [];
  for (const m of body.matchAll(/!\[[^\]]*\]\(\s*image:([0-9a-f-]{36})\s*\)/gi)) {
    if (m[1] && UUID.test(m[1])) out.push(m[1].toLowerCase());
  }
  return [...new Set(out)];
}

export function sanitiseLessonBody(raw: string, ownImages: ReadonlySet<string>): SanitisedBody {
  const removed = { html: 0, images: 0, links: 0 };
  const normal = raw.replace(/\r\n?/g, '\n').replaceAll(String.fromCharCode(0), '');
  // split() with a capturing group alternates prose and protected spans.
  const body = normal
    .split(PROTECTED)
    .map((part, i) => (i % 2 === 1 ? part : sanitiseProse(part, ownImages, removed)))
    .join('')
    .replace(/\n{4,}/g, '\n\n\n')
    .trim();
  return { body, wordCount: countWords(body), removed };
}

function sanitiseProse(text: string, ownImages: ReadonlySet<string>, removed: SanitisedBody['removed']): string {
  let body = text.replace(/<!--[\s\S]*?-->/g, () => {
    removed.html += 1;
    return '';
  });
  body = body.replace(TAG, () => {
    removed.html += 1;
    return '';
  });

  // Images first, so the link pattern does not see "![alt](url)" as "[alt](url)".
  body = body.replace(/!\[([^\]]*)\]\(\s*([^)\s]*)(?:\s+"[^"]*")?\s*\)/g, (_whole, alt: string, url: string) => {
    const id = /^image:([0-9a-f-]{36})$/i.exec(url)?.[1]?.toLowerCase();
    if (id && UUID.test(id) && ownImages.has(id)) return `![${alt}](image:${id})`;
    removed.images += 1;
    return alt;
  });

  return body.replace(/(^|[^!])\[([^\]]*)\]\(\s*([^)\s]*)(?:\s+"[^"]*")?\s*\)/g, (whole: string, before: string, label: string, url: string) => {
    if (/^(https?:\/\/|mailto:)/i.test(url)) return whole;
    removed.links += 1;
    return `${before}${label}`;
  });
}

/** Words a reader reads: markup, formulas' symbols and image references are not words. */
export function countWords(body: string): number {
  const text = body
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\]\([^)]*\)/g, ' ')
    .replace(/[#>*_`~|[\]$\\-]+/g, ' ');
  return (text.match(/[\p{L}\p{N}]+(?:['’][\p{L}]+)?/gu) ?? []).length;
}
