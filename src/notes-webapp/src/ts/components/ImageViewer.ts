import m from "mithril";
import { size } from "../utils/ImportText";
import { imageBytes, TextOrImage } from "../utils/ImageData";

let shown: { src: string; caption: string } | undefined;
let host: HTMLElement | undefined;

/**
 * {@code src} over the whole page, at its size or fitted, zoomed in with the browser's pinch. A
 * history entry of its own: Back closes it, as a tap does, or Escape. Outside of any page's
 * rendering, for the note's and the published page alike.
 */
export function openImage(src: string, caption: string) {
  if (shown) return;
  shown = { src, caption };
  history.pushState({ imageViewer: true }, "");
  window.addEventListener("popstate", onPop);
  document.addEventListener("keydown", onKey);
  render();
}

function onPop() {
  shown = undefined;
  window.removeEventListener("popstate", onPop);
  document.removeEventListener("keydown", onKey);
  render();
}

function onKey(e: KeyboardEvent) {
  if (e.key !== "Escape") return;
  e.preventDefault();
  history.back();
}

function render() {
  host ??= document.body.appendChild(document.createElement("div"));
  m.render(host, shown ? m(".imageviewer", { role: "dialog", "aria-label": shown.caption || "Image", onclick: () => history.back() }, [
    m("img", { src: shown.src, alt: shown.caption }),
    shown.caption ? m(".imageviewercaption", shown.caption) : null,
  ]) : null);
}

/** An image in a line of text, the line's height: a click opens it. */
export function inlineImage(src: string, caption: string): m.Children {
  return m("img.inlineimage", { src, alt: caption, title: caption || undefined, onclick: () => openImage(src, caption) });
}

/** An image as a block, its caption under it: a click opens it. */
export function figure(src: string, caption: string): m.Children {
  return m("figure.noteimage", [
    m("img", { src, alt: caption, onclick: () => openImage(src, caption) }),
    caption ? m("figcaption", caption) : null,
  ]);
}

/** A thumbnail a line high and the image's size, where the text matters more: a diff. */
export function imageChip(src: string): m.Children {
  return m("span.imagechip", { onclick: () => openImage(src, "") }, [m("img", { src, alt: "" }), size(imageBytes(src))]);
}

/** A plain note's text as it is, its images as figures. */
export function textWithImages(parts: TextOrImage[]): m.Children {
  return parts.map((part) => ("text" in part ? part.text : figure(part.src, part.caption)));
}
