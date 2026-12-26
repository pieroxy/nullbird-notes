import m from "mithril";
import { addPendingEdits } from "../../../common/ts/sync/PendingEdits";
import { isMerged, shownText } from "../utils/TaskText";

export interface TextEditorAttrs {
  /** The task's, when the editor opens: later changes don't touch what's being typed. */
  text: string;
  label: string;
  onSave: (text: string) => void;
  onClose: () => void;
}

/**
 * A task's text being edited in its place. Enter, or leaving it, saves; Escape doesn't. Emptied, it
 * stays as it was. Saved only if changed: another device may have changed it meanwhile.
 */
export class TextEditor implements m.ClassComponent<TextEditorAttrs> {
  private saved = "";
  private draft = "";
  private merged = false;
  private closed = false;
  private stopReporting?: () => void;

  oninit({ attrs }: m.Vnode<TextEditorAttrs>) {
    this.saved = this.draft = shownText(attrs.text);
    this.merged = isMerged(attrs.text);
    // The page may go away while typing.
    this.stopReporting = addPendingEdits(() => this.save(attrs));
  }

  oncreate({ dom }: m.VnodeDOM<TextEditorAttrs>) {
    const area = dom as HTMLTextAreaElement;
    area.focus();
    area.setSelectionRange(area.value.length, area.value.length);
    fit(area);
  }

  onremove({ attrs }: m.VnodeDOM<TextEditorAttrs>) {
    this.stopReporting?.();
    if (!this.closed) this.save(attrs);
    this.closed = true;
  }

  view({ attrs }: m.Vnode<TextEditorAttrs>): m.Children {
    return m("textarea.texteditor", {
      rows: 1, "aria-label": attrs.label, enterkeyhint: "done", value: this.draft,
      oninput: (e: InputEvent) => {
        const area = e.target as HTMLTextAreaElement;
        this.draft = area.value;
        fit(area);
      },
      onkeydown: (e: KeyboardEvent) => {
        // Enter also picks a word in an input method.
        if (e.isComposing || (e.key !== "Enter" && e.key !== "Escape")) return;
        e.preventDefault();
        this.close(attrs, e.key === "Enter");
      },
      onblur: () => this.close(attrs, true),
    });
  }

  /** Once: closing removes it, which blurs it. */
  private close(attrs: TextEditorAttrs, save: boolean) {
    if (this.closed) return;
    this.closed = true;
    if (save) this.save(attrs);
    attrs.onClose();
  }

  private save(attrs: TextEditorAttrs) {
    const text = this.draft.trim();
    if (!text || (text === this.saved && !this.merged)) return;
    this.saved = text;
    this.merged = false;
    attrs.onSave(text);
  }
}

/** As tall as its text. */
function fit(area: HTMLTextAreaElement) {
  area.style.height = "auto";
  area.style.height = area.scrollHeight + "px";
}
