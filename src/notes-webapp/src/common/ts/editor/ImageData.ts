/**
 * Images in a note's text, "![caption](data:image/…;base64,…)" (see ImageEncode): their base64,
 * unreadable and long, is left out of what reads the text as words, and shown as the image wherever
 * the text is. Found in one pass, whatever the text: a note can't make this slow.
 */
// Linear: each match starts with "data:image/", which none of its parts can contain again.
const DATA_URL = /data:image\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]*/g;
// Linear likewise, from "](data:image/": the caption is found by hand, back from there (see images).
const IMAGE_DATA = /\]\((data:image\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]*)\)/g;
const MARK = "data:image/";

/** The whole of {@code url} is an image's data URL: one to show, never to follow. */
export function isImageData(url: string): boolean {
  return /^data:image\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]*$/.test(url);
}

/** Each data URL as as many spaces: positions stay those of the note, and nothing matches a search in them. */
export function blankImageData(text: string): string {
  return text.includes(MARK) ? text.replace(DATA_URL, (url) => " ".repeat(url.length)) : text;
}

/**
 * A line shown as text, a title or an excerpt: up to its first image's data, without that image's
 * "![", so that "![Whiteboard](data:…" is "Whiteboard". As the server's titles (UserNoteStore.title).
 */
export function beforeImageData(line: string): string {
  const cut = line.indexOf("](data:");
  if (cut < 0) return line;
  const before = line.slice(0, cut);
  const open = before.lastIndexOf("![");
  return open < 0 ? before : before.slice(0, open) + before.slice(open + 2);
}

/** Each data URL replaced by what {@code by} makes of it. */
export function replaceImageData(text: string, by: (url: string) => string): string {
  return text.includes(MARK) ? text.replace(DATA_URL, by) : text;
}

/** Where each data URL is in {@code text}, from {@code offset} on. */
export function dataUrlRanges(text: string, offset = 0): { from: number; to: number; url: string }[] {
  if (!text.includes(MARK)) return [];
  return [...text.matchAll(DATA_URL)].map((match) => ({ from: offset + match.index, to: offset + match.index + match[0].length, url: match[0] }));
}

/** The size of the image itself, before base64. */
export function imageBytes(url: string): number {
  const data = url.length - url.indexOf(",") - 1;
  const padding = url.endsWith("==") ? 2 : url.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor(data * 3 / 4) - padding);
}

/**
 * Where the "![" of an image whose "](" is at {@code close} starts, searching back no further than
 * {@code floor}: on the same line, with no "]" in its caption. -1 if there's none: no image.
 */
export function imageStart(text: string, close: number, floor = 0): number {
  for (let at = close - 1; at > floor; at--) {
    const c = text[at];
    if (c === "\n" || c === "]") return -1;
    if (c === "[" && text[at - 1] === "!") return at - 1;
  }
  return -1;
}

/** Each image in {@code text}, in order: where it is, its data URL and its caption. */
function images(text: string): { from: number; to: number; src: string; caption: string }[] {
  if (!text.includes(MARK)) return [];
  const found: { from: number; to: number; src: string; caption: string }[] = [];
  // Each search back stops where the last match ended: together, they read the text once.
  let floor = -1;
  for (const match of text.matchAll(IMAGE_DATA)) {
    const start = imageStart(text, match.index, floor);
    const end = match.index + match[0].length;
    if (start >= 0) found.push({ from: start, to: end, src: match[1], caption: text.slice(start + 2, match.index) });
    floor = end - 1;
  }
  return found;
}

export type TextOrImage = { text: string } | { src: string; caption: string };

/** {@code text} cut around its images: for text shown as it is, a plain note's. */
export function splitImages(text: string): TextOrImage[] {
  const parts: TextOrImage[] = [];
  let at = 0;
  for (const image of images(text)) {
    if (image.from > at) parts.push({ text: text.slice(at, image.from) });
    parts.push({ src: image.src, caption: image.caption });
    at = image.to;
  }
  if (at < text.length || parts.length === 0) parts.push({ text: text.slice(at) });
  return parts;
}
