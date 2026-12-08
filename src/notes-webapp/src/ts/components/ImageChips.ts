import { EditorState, Extension, RangeSet, StateField, Text } from "@codemirror/state";
import { Decoration, DecorationSet, EditorView, WidgetType } from "@codemirror/view";
import { dataUrlRanges, imageBytes, imageStart } from "../utils/ImageData";
import { size } from "../utils/ImportText";
import { openImage } from "./ImageViewer";

/** An image's data URL, shown as a thumbnail a line high and its size: "![Whiteboard]([▪] 150 KB)". */
class ImageChip extends WidgetType {
  constructor(readonly url: string) {
    super();
  }

  eq(other: ImageChip): boolean {
    return other.url === this.url;
  }

  /** Its events go to the editor's handlers (see openOnClick), which a widget's don't by default. */
  ignoreEvent(): boolean {
    return false;
  }

  toDOM(): HTMLElement {
    const chip = document.createElement("span");
    chip.className = "cm-imagechip";
    const img = document.createElement("img");
    img.src = this.url;
    img.alt = "";
    chip.append(img, size(imageBytes(this.url)));
    return chip;
  }
}

function chips(doc: Text, from: number, to: number): { from: number; to: number; value: Decoration }[] {
  return dataUrlRanges(doc.sliceString(from, to), from)
    .map((range) => ({ from: range.from, to: range.to, value: Decoration.replace({ widget: new ImageChip(range.url) }) }));
}

/**
 * Over the whole text, kept up to date line by line: what the viewport covers could cut a data URL
 * in two, and leave part of it showing. Atomic: the caret steps over a chip, Backspace removes it whole.
 */
const imageChipField = StateField.define<DecorationSet>({
  create: (state: EditorState) => RangeSet.of(chips(state.doc, 0, state.doc.length).map((c) => c.value.range(c.from, c.to))),
  update(decorations, tr) {
    if (!tr.docChanged) return decorations;
    decorations = decorations.map(tr.changes);
    tr.changes.iterChangedRanges((_fromA, _toA, fromB, toB) => {
      const from = tr.state.doc.lineAt(fromB).from;
      const to = tr.state.doc.lineAt(toB).to;
      decorations = decorations.update({
        filterFrom: from,
        filterTo: to,
        filter: (start, end) => end < from || start > to,
        add: chips(tr.state.doc, from, to).map((c) => c.value.range(c.from, c.to)),
      });
    });
    return decorations;
  },
  provide: (field) => [EditorView.decorations.from(field), EditorView.atomicRanges.of((view) => view.state.field(field))],
});

/**
 * A chip clicked: its image over the page, captioned as written right before it. Pressed, it
 * leaves the caret and the focus alone: a phone's keyboard would come up under the image.
 */
const openOnClick = EditorView.domEventHandlers({
  mousedown(event) {
    if (!(event.target as Element).closest?.(".cm-imagechip")) return false;
    event.preventDefault();
    return true;
  },
  click(event, view) {
    const chip = (event.target as Element).closest?.(".cm-imagechip");
    if (!chip) return false;
    const pos = view.posAtDOM(chip);
    let url: string | undefined;
    view.state.field(imageChipField).between(pos, pos + 1, (from, _to, value) => {
      if (from === pos) url = (value.spec.widget as ImageChip).url;
    });
    if (!url) return false;
    const before = view.state.doc.sliceString(view.state.doc.lineAt(pos).from, pos);
    const close = before.length - 2;
    const start = before.endsWith("](") ? imageStart(before, close) : -1;
    openImage(url, start >= 0 ? before.slice(start + 2, close) : "");
    return true;
  },
});

const chipTheme = EditorView.theme({
  ".cm-imagechip": { color: "var(--text-muted)", whiteSpace: "nowrap", cursor: "zoom-in" },
  ".cm-imagechip img": {
    height: "1.2em", width: "auto", maxWidth: "3em", objectFit: "cover", verticalAlign: "text-bottom",
    marginRight: "0.3em", border: "1px solid var(--border)", borderRadius: "2px",
  },
});

/** Images in the text as chips, in every note: Markdown or not, a data URL is unreadable. */
export const imageChips: Extension = [imageChipField, openOnClick, chipTheme];
