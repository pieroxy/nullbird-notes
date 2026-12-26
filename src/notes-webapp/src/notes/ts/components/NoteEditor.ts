import { history, historyKeymap, indentLess, indentMore, indentWithTab, insertNewline, isolateHistory, standardKeymap } from "@codemirror/commands";
import { Annotation, ChangeSet, Compartment, EditorState, Extension, RangeSetBuilder, StateEffect, StateField, Transaction } from "@codemirror/state";
import { Decoration, DecorationSet, EditorView, keymap, placeholder, ViewPlugin, ViewUpdate, WidgetType } from "@codemirror/view";
import m from "mithril";
import { TagOptions } from "../../../common/ts/auto/api-types";
import { LocalNote } from "../../../common/ts/sync/LocalNote";
import { addPendingEdits } from "../../../common/ts/sync/PendingEdits";
import { computeSplice } from "../../../common/ts/sync/Splice";
import { continueList } from "../utils/ListContinuation";
import { formatList, ListKind, taskShorthand } from "../utils/ListFormat";
import { isMergeMark, removedMergeMark } from "../utils/MergeMarks";
import { htmlToMarkdown } from "../utils/PasteMarkdown";
import { encodeImage } from "../utils/ImageEncode";
import { Platform } from "../../../common/ts/utils/Platform";
import { imageChips } from "./ImageChips";
import { syntaxTree } from "@codemirror/language";
import { SyntaxNode } from "@lezer/common";
import { MAX_MATCHES, Range } from "../utils/Search";
import { icon, iconButton, IconName } from "../../../common/ts/components/Icons";
import { InlineStyle, toggleInline } from "../utils/InlineFormat";
import { markdownStyle } from "./MarkdownStyle";
import { toggledTask } from "./MarkdownTree";
import { MarkdownView, ScrollAnchor, viewTop } from "./MarkdownView";
import { PublishPanel } from "./PublishPanel";
import { TagEditor } from "./TagEditor";

/** While a search is active. */
export interface FindAttrs {
  /** In the note's text; one more than {@link MAX_MATCHES} when there are more. */
  matches: Range[];
  /** The one selected, -1 before stepping to any. */
  current: number;
  /** Changed to select the current match. */
  jump: number;
  /** Matched by a tag only: nothing in the text. */
  byTag: boolean;
  onStep: (direction: 1 | -1) => void;
  onClear: () => void;
}

export interface NoteEditorAttrs {
  note: LocalNote;
  tags: string[];
  monospace: boolean;
  nowrap: boolean;
  markdown: boolean;
  /** Its Markdown rendered instead of the editor. */
  viewing: boolean;
  onView: (viewing: boolean) => void;
  /** The publish panel shown, with the note's link if it's published. */
  publishing?: { token: string | undefined; onClose: () => void };
  onEdit: (text: string) => void;
  onAddTag: (tag: string) => boolean;
  onRemoveTag: (tag: string) => void;
  /** How each tag looks (see TagLook). */
  tagOptions: { [tag: string]: TagOptions };
  /** The tags to suggest while one is typed, in the panel's order (see TagEditor). */
  knownTags: string[];
  /** Fonts its tags give it (CSS font-family values, see Fonts.tagFontValue), in place of the user's. */
  noteFont?: string;
  monoFont?: string;
  find?: FindAttrs;
  /** The formatting stripe shown above the text (see formatBar). */
  formatting: boolean;
  /** Changed to replace the selection with {@code text} (none: nothing), then take the focus if {@code focus}. */
  insertCommand?: { text: string; focus: boolean; seq: number };
  /** An image pasted, dropped or picked couldn't be read. */
  onImageError: (message: string) => void;
}

/**
 * Where each note was left: what showed at its top (editor or view) and its selection. In memory
 * only: it helps going back and forth between notes, not reopening one days later.
 */
const leftAt = new Map<string, { top?: ScrollAnchor; anchor: number; head: number }>();

/**
 * How long typing waits to be reported to the notes, from its last change: that redraws the page,
 * which in between would delay the input to come. iOS sends the line break of an Enter that
 * autocorrects a word some 20 ms after the correction, and CodeMirror waits 50 ms for it: later, it
 * applies Enter itself, and then the line break as text, a second one.
 */
const REPORT_DELAY = 150;

/**
 * The note's text went from {@code base} to {@code text} elsewhere, while {@code typed} (over base)
 * wasn't reported yet: the change to apply to the editor, over what's typed, and what's typed, now
 * over text. Neither is lost.
 */
export function synced(base: string, text: string, typed: ChangeSet | undefined): { changes: ChangeSet; typed: ChangeSet | undefined } {
  const splice = computeSplice(base, text);
  const changes = ChangeSet.of({ from: splice.prefixLength, to: base.length - splice.suffixLength, insert: splice.middle }, base.length);
  return typed ? { changes: changes.map(typed, true), typed: typed.map(changes) } : { changes, typed };
}

/** On changes synced from elsewhere: not the user's to undo, nor to report back as an edit. */
const remote = Annotation.define<boolean>();

const setMatches = StateEffect.define<{ matches: Range[]; current: number }>();

/** The search matches, highlighted; kept in place by edits until the next {@link setMatches}. */
const matchField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(decorations, tr) {
    for (const effect of tr.effects) if (effect.is(setMatches)) return matchDecorations(effect.value.matches, effect.value.current, tr.state.doc.length);
    return decorations.map(tr.changes);
  },
  provide: (field) => EditorView.decorations.from(field),
});

const matchMark = Decoration.mark({ class: "cm-match" });
const currentMark = Decoration.mark({ class: "cm-match cm-match-current" });

function matchDecorations(matches: Range[], current: number, length: number): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  matches.slice(0, MAX_MATCHES).forEach((match, i) => {
    if (match.end <= length) builder.add(match.start, match.end, i === current ? currentMark : matchMark);
  });
  return builder.finish();
}

/** Enter on a list item continues the list (see {@link continueList}); Shift+Enter is a plain line break. */
const listKeymap = keymap.of([{
  key: "Enter",
  run: (view) => {
    const { main } = view.state.selection;
    if (view.state.selection.ranges.length > 1 || !main.empty) return insertNewline(view);
    const line = view.state.doc.lineAt(main.head);
    const edit = continueList(line.text, main.head - line.from);
    if (!edit) return insertNewline(view);
    const to = line.from + edit.from + edit.insert.length;
    view.dispatch({
      changes: { from: line.from + edit.from, to: line.from + edit.to, insert: edit.insert },
      selection: { anchor: edit.insert === "" ? line.from : to },
      scrollIntoView: true,
      userEvent: "input",
    });
    return true;
  },
  shift: insertNewline,
},
{ key: "Mod-Shift-8", run: (view) => makeList(view, "bullet") },
{ key: "Mod-Shift-7", run: (view) => makeList(view, "number") },
{ key: "Mod-Shift-9", run: (view) => makeList(view, "task") },
]);

/** Markdown notes only: elsewhere, "**" is just two asterisks. */
const styleKeymap = keymap.of([
  { key: "Mod-b", run: (view) => toggleStyle(view, "bold") },
  { key: "Mod-i", run: (view) => toggleStyle(view, "italic") },
]);

/** One undoable edit; the caret stays after a marker inserted at it. */
function makeList(view: EditorView, kind: ListKind): boolean {
  const { state } = view;
  const { main } = state.selection;
  const edits = formatList(state.doc.toString(), main.from, main.to, kind);
  if (edits.length === 0) return true;
  const changes = ChangeSet.of(edits, state.doc.length);
  view.dispatch({ changes, selection: state.selection.map(changes, 1), scrollIntoView: true, userEvent: "input" });
  return true;
}

/** "[]" then a space at the start of a line becomes an unchecked task; undo brings the "[] " back. */
const taskShorthandInput = EditorView.inputHandler.of((view, from, to, text) => {
  if (text !== " " || from !== to || view.state.selection.ranges.length > 1) return false;
  const line = view.state.doc.lineAt(from);
  const indent = taskShorthand(view.state.sliceDoc(line.from, from));
  if (indent === null) return false;
  view.dispatch({ changes: { from, insert: " " }, selection: { anchor: from + 1 }, userEvent: "input.type" });
  const start = line.from + indent.length;
  view.dispatch({
    changes: { from: start, to: from + 1, insert: "- [ ] " },
    selection: { anchor: start + 6 },
    annotations: isolateHistory.of("before"),
    userEvent: "input",
  });
  return true;
});

/** A merge mark's line removed, with its line break (see MergeMarks). */
function removeMergeMark(view: EditorView, pos: number) {
  const line = view.state.doc.lineAt(pos);
  if (!isMergeMark(line.text)) return;
  const last = line.number === view.state.doc.lines;
  view.dispatch({ changes: { from: last ? Math.max(0, line.from - 1) : line.from, to: last ? line.to : line.to + 1 }, userEvent: "delete" });
  view.focus();
}

class MergeIcon extends WidgetType {
  eq(): boolean {
    return true;
  }

  toDOM(): HTMLElement {
    const span = document.createElement("span");
    span.className = "cm-mergeicon";
    span.textContent = "⚠";
    span.setAttribute("aria-hidden", "true");
    return span;
  }
}

class MergeRemove extends WidgetType {
  eq(): boolean {
    return true;
  }

  toDOM(view: EditorView): HTMLElement {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "cm-mergeremove";
    button.textContent = "×";
    button.title = "Remove this mark, once the text below is checked";
    button.setAttribute("aria-label", button.title);
    // The caret stays where it was until the click.
    button.addEventListener("mousedown", (e) => e.preventDefault());
    button.addEventListener("click", () => removeMergeMark(view, view.posAtDOM(button)));
    return button;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

const mergeLine = Decoration.line({ class: "cm-mergemark" });
const mergeIcon = Decoration.widget({ widget: new MergeIcon(), side: -1 });
const mergeRemove = Decoration.widget({ widget: new MergeRemove(), side: 1 });

function mergeDecorations(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  for (const { from, to } of view.visibleRanges) {
    for (let pos = from; pos <= to;) {
      const line = view.state.doc.lineAt(pos);
      if (isMergeMark(line.text)) {
        builder.add(line.from, line.from, mergeLine);
        builder.add(line.from, line.from, mergeIcon);
        builder.add(line.to, line.to, mergeRemove);
      }
      pos = line.to + 1;
    }
  }
  return builder.finish();
}

/** Merge marks, markdown or not: in red across the line, with a button removing them. Only the lines in sight: a note can be huge. */
const mergeMarks = ViewPlugin.fromClass(class {
  decorations: DecorationSet;

  constructor(view: EditorView) {
    this.decorations = mergeDecorations(view);
  }

  update(update: ViewUpdate) {
    if (update.docChanged || update.viewportChanged) this.decorations = mergeDecorations(update.view);
  }
}, { decorations: (plugin) => plugin.decorations });

/**
 * A resize of the editor (a phone's keyboard coming up, a rotation, a pane dragged) keeps the top
 * line in place: a shorter editor, or lines rewrapped narrower above the caret, can leave the caret
 * below the bottom. Scrolled back in sight, if it was before and the editor has the focus.
 */
const caretInSightOnResize = ViewPlugin.fromClass(class {
  private width = -1;
  private height = -1;
  private inSight = false;
  private readonly measureReq: { key: object; read: () => number; write: (by: number) => void };

  constructor(private readonly view: EditorView) {
    this.measureReq = { key: this, read: () => this.read(), write: (by) => {
      if (by) view.scrollDOM.scrollTop += by;
    } };
    view.requestMeasure(this.measureReq);
  }

  update(update: ViewUpdate) {
    if (update.geometryChanged || update.selectionSet || update.focusChanged) this.check();
  }

  check() {
    this.view.requestMeasure(this.measureReq);
  }

  /** How far to scroll: non-zero only after a resize that took the caret out of sight. */
  private read(): number {
    const scroller = this.view.scrollDOM;
    const resized = scroller.clientWidth !== this.width || scroller.clientHeight !== this.height;
    const wasInSight = this.inSight;
    this.width = scroller.clientWidth;
    this.height = scroller.clientHeight;
    const caret = this.view.coordsAtPos(this.view.state.selection.main.head);
    const top = scroller.getBoundingClientRect().top;
    const bottom = top + scroller.clientHeight;
    this.inSight = !!caret && caret.top >= top && caret.bottom <= bottom;
    if (!resized || !wasInSight || this.inSight || !caret || !this.view.hasFocus) return 0;
    this.inSight = true;
    return caret.bottom > bottom ? caret.bottom + 5 - bottom : caret.top - 5 - top;
  }
}, {
  eventHandlers: {
    scroll() {
      this.check();
    },
  },
});

/** Inside code, where Markdown is just text: a paste stays as copied. */
function inCode(view: EditorView, pos: number): boolean {
  for (let node: SyntaxNode | null = syntaxTree(view.state).resolveInner(pos, -1); node; node = node.parent) {
    if (node.name === "FencedCode" || node.name === "InlineCode" || node.name === "CodeBlock") return true;
  }
  return false;
}

/**
 * In a Markdown note, pasted formatted text keeps what Markdown can hold (see PasteMarkdown):
 * bold, italic, links, lists… Ctrl+Shift+V pastes plain text: browsers give only that, then.
 */
const markdownPaste = EditorView.domEventHandlers({
  paste(event, view) {
    const html = event.clipboardData?.getData("text/html");
    if (!html || inCode(view, view.state.selection.main.from)) return false;
    const markdown = htmlToMarkdown(html);
    if (markdown === undefined) return false;
    event.preventDefault();
    view.dispatch(view.state.replaceSelection(markdown), { scrollIntoView: true, userEvent: "input.paste" });
    return true;
  },
});

function imageFiles(data: DataTransfer | null): File[] {
  return data ? [...data.files].filter((file) => file.type.startsWith("image/")) : [];
}

/** Its name without its extension, as an image's caption: no brackets, which would end it. */
function captionOf(file: File): string {
  return file.name.replace(/\.[^.]*$/, "").replace(/[[\]\n\r]/g, " ").trim();
}

/**
 * Each image, encoded (see ImageEncode), on a line of its own at the selection as it is once
 * they're ready: consecutive ones make a row (see MarkdownView). Captioned with their file names,
 * unless {@code captioned} is false: a pasted image's is meaningless ("image.png").
 */
async function insertImages(view: EditorView, files: File[], captioned: boolean, onError: (message: string) => void) {
  const lines: string[] = [];
  for (const file of files) {
    try {
      const { dataUrl } = await encodeImage(file);
      lines.push("![" + (captioned ? captionOf(file) : "") + "](" + dataUrl + ")");
    } catch {
      onError("“" + file.name + "” couldn't be read as an image.");
    }
  }
  if (lines.length === 0 || !view.dom.isConnected) return;
  const { from, to } = view.state.selection.main;
  const doc = view.state.doc;
  const insert = (from === doc.lineAt(from).from ? "" : "\n") + lines.join("\n") + (to === doc.lineAt(to).to ? "" : "\n");
  view.dispatch({ changes: { from, to, insert }, selection: { anchor: from + insert.length }, scrollIntoView: true, userEvent: "input.paste" });
}

/**
 * A paste's images, unless it has plain text: then it's text, which spreadsheets and word processors
 * copy along with a picture of it. A browser's copied image has none, only HTML with an <img>.
 */
export function pastedImages(data: DataTransfer | null): File[] {
  return data?.getData("text/plain").trim() ? [] : imageFiles(data);
}

/** Image files pasted or dropped, in any note: ahead of a paste's HTML, which a copied image may come with. */
function imageInput(onError: (message: string) => void): Extension {
  return EditorView.domEventHandlers({
    paste(event, view) {
      const files = pastedImages(event.clipboardData);
      if (files.length === 0) return false;
      event.preventDefault();
      void insertImages(view, files, false, onError);
      return true;
    },
    drop(event, view) {
      const files = imageFiles(event.dataTransfer);
      if (files.length === 0) return false;
      event.preventDefault();
      const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
      if (pos !== null) view.dispatch({ selection: { anchor: pos } });
      void insertImages(view, files, true, onError);
      return true;
    },
  });
}

/** The picker of the device: its files, or on a phone, its photos and camera. */
function pickImages(view: EditorView, onError: (message: string) => void) {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "image/*";
  input.multiple = true;
  input.onchange = () => void insertImages(view, [...(input.files ?? [])], true, onError);
  input.click();
}

/**
 * Styles inside the editor's shadow root, where the page's stylesheet doesn't apply: CSS variables
 * still do.
 */
const theme = EditorView.theme({
  "&": { flex: "1", minHeight: "0", background: "var(--bg)", color: "var(--text)" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { fontFamily: "var(--font-note)", fontSize: "var(--editor-font-size)", lineHeight: "1.5" },
  ".cm-content": { padding: "16px 0", caretColor: "var(--text)" },
  ".cm-line": { padding: "0 20px" },
  "&.monospace .cm-scroller": { fontFamily: "var(--font-mono)", fontSize: "var(--editor-mono-font-size)" },
  ".cm-placeholder": { color: "var(--text-muted)" },
  ".cm-match": { background: "var(--match-bg)", borderRadius: "2px" },
  ".cm-match-current": { background: "var(--match-current-bg)", color: "var(--text-on-accent)" },
  ".cm-mergemark": { background: "var(--merge-bg)", color: "var(--merge-text)", fontWeight: "600" },
  // Over the Markdown coloring, which comes later at the same specificity: "[!merge]" would be a link's.
  "& .cm-line.cm-mergemark span:not(.cm-match)": { color: "inherit", fontWeight: "inherit", fontStyle: "inherit" },
  ".cm-mergeicon": { marginRight: "6px" },
  ".cm-mergeremove": {
    marginLeft: "8px", padding: "0 6px", border: "none", borderRadius: "4px", background: "transparent",
    color: "inherit", font: "inherit", cursor: "pointer",
  },
  ".cm-mergeremove:hover": { background: "var(--merge-border)" },
});

/**
 * CodeMirror, in a shadow root: there it styles itself with a constructable stylesheet, where in
 * the document it would add a <style> element, which the CSP refuses. Its text is set from the
 * note only when they differ (a change synced from elsewhere), as the smallest change, so that the
 * caret and the undo history stay where they apply.
 * <p>
 * Stepping through search matches selects each one without focusing the editor: a phone doesn't
 * bring its keyboard up over the note.
 * <p>
 * Viewing, the editor stays, hidden: a task ticked in the view is an edit of its own (undoable, as
 * typed), and editing again finds the caret and history where they were.
 */
export class NoteEditor implements m.ClassComponent<NoteEditorAttrs> {
  private editor?: EditorView;
  private onEdit?: (text: string) => void;
  private onImageError?: (message: string) => void;
  /** Called once images are encoded, outside of mithril's events. */
  private readonly imageError = (message: string) => {
    this.onImageError?.(message);
    m.redraw();
  };
  private readonly options = new Compartment();
  private optionsKey?: string;
  /** The text last reported or applied: comparing with it spares rebuilding the document's string. */
  private text = "";
  /** The changes typed since {@link text}, not reported yet: over it. */
  private unreported?: ChangeSet;
  private reportTimer?: ReturnType<typeof setTimeout>;
  private stopPendingEdits?: () => void;
  /** Its text, to the notes now. */
  private readonly report = () => {
    clearTimeout(this.reportTimer);
    if (!this.unreported || !this.editor) return;
    this.unreported = undefined;
    this.text = this.editor.state.doc.toString();
    this.onEdit!(this.text);
  };
  /**
   * A press anywhere but in the text, or a shortcut: what it does may read the note from the notes.
   * Not a plain key in the text: reporting then is what typing waits not to do.
   */
  private readonly reportFirst = (e: Event) => {
    if (!this.unreported) return;
    const inText = this.dom?.querySelector(".cmhost")?.contains(e.target as Node);
    if (!inText || (e instanceof KeyboardEvent && (e.ctrlKey || e.metaKey))) this.report();
  };
  private lastJump?: number;
  private lastMatches?: Range[];
  private lastCurrent?: number;
  private lastInsertSeq?: number;
  private wasViewing = false;
  /** Where the caret goes once the editor shows: where the view was clicked to edit (see MarkdownView.onEditAt). */
  private caretOnShow?: number;
  /** Switching between editor and view: what the one left showed at its top, for the other to show there too. */
  private anchor?: ScrollAnchor;
  private dom?: HTMLElement;

  /** Back where it was left, unless a search shows its match: for the view's first render too. */
  oninit({ attrs }: m.Vnode<NoteEditorAttrs>) {
    if (!attrs.find?.matches[attrs.find.current]) this.anchor = leftAt.get(attrs.note.id)?.top;
  }

  oncreate({ attrs, dom }: m.VnodeDOM<NoteEditorAttrs>) {
    this.dom = dom as HTMLElement;
    this.onEdit = attrs.onEdit;
    this.onImageError = attrs.onImageError;
    this.text = attrs.note.text;
    this.optionsKey = optionsKey(attrs);
    this.lastInsertSeq = attrs.insertCommand?.seq;
    const host = dom.querySelector(".cmhost")!;
    const root = host.attachShadow({ mode: "open" });
    this.editor = new EditorView({
      root,
      parent: root,
      state: EditorState.create({
        doc: attrs.note.text,
        extensions: [
          // First: ahead of the Markdown paste (see options).
          imageInput(this.imageError),
          imageChips,
          history(),
          listKeymap,
          keymap.of([...standardKeymap, ...historyKeymap, indentWithTab]),
          EditorView.contentAttributes.of({ spellcheck: "true", autocorrect: "on", autocapitalize: "sentences" }),
          placeholder("Start typing…"),
          theme,
          matchField,
          mergeMarks,
          caretInSightOnResize,
          this.options.of(options(attrs)),
          EditorView.updateListener.of((update) => {
            for (const tr of update.transactions) {
              if (tr.docChanged && !tr.annotation(remote)) this.unreported = this.unreported ? this.unreported.compose(tr.changes) : tr.changes;
            }
            if (!this.unreported) return;
            clearTimeout(this.reportTimer);
            if (update.view.hasFocus) this.reportTimer = setTimeout(this.report, REPORT_DELAY);
            else this.report();
          }),
        ],
      }),
    });
    this.stopPendingEdits = addPendingEdits(this.report);
    document.addEventListener("pointerdown", this.reportFirst, true);
    document.addEventListener("keydown", this.reportFirst, true);
    this.wasViewing = attrs.viewing;
    this.restore(attrs.note.id);
    if (attrs.note.text === "" && !attrs.viewing) this.editor.focus();
    this.showFind(attrs);
  }

  /** The note may have changed since, synced from elsewhere: positions past its end are dropped. */
  private restore(id: string) {
    const left = leftAt.get(id);
    if (!left) return;
    const view = this.editor!;
    const length = view.state.doc.length;
    const top = this.anchor && !this.wasViewing && this.anchor.pos <= length ? this.anchor : undefined;
    view.dispatch({
      selection: left.anchor <= length && left.head <= length ? { anchor: left.anchor, head: left.head } : undefined,
      effects: top ? EditorView.scrollIntoView(top.pos, { y: "start", yMargin: Math.max(0, top.offset) }) : [],
    });
  }

  /** Before the side being left is gone. */
  onbeforeupdate({ attrs }: m.Vnode<NoteEditorAttrs>): boolean {
    if (attrs.viewing !== this.wasViewing) this.anchor = this.wasViewing ? viewTop(this.dom!) : editorTop(this.editor!);
    return true;
  }

  onupdate({ attrs }: m.VnodeDOM<NoteEditorAttrs>) {
    const view = this.editor!;
    this.onEdit = attrs.onEdit;
    this.onImageError = attrs.onImageError;
    this.syncText(attrs.note.text);
    if (optionsKey(attrs) !== this.optionsKey) {
      this.optionsKey = optionsKey(attrs);
      view.dispatch({ effects: this.options.reconfigure(options(attrs)) });
    }
    this.showFind(attrs);
    this.showOrHide(attrs);
    if (attrs.insertCommand && attrs.insertCommand.seq !== this.lastInsertSeq) {
      this.lastInsertSeq = attrs.insertCommand.seq;
      if (!attrs.viewing) {
        if (attrs.insertCommand.text) view.dispatch(view.state.replaceSelection(attrs.insertCommand.text), { scrollIntoView: true, userEvent: "input" });
        if (attrs.insertCommand.focus) view.focus();
      }
    }
  }

  /** Still in the document: its layout can be read. */
  onremove({ attrs }: m.VnodeDOM<NoteEditorAttrs>) {
    const view = this.editor;
    if (!view) return;
    this.report();
    this.stopPendingEdits?.();
    document.removeEventListener("pointerdown", this.reportFirst, true);
    document.removeEventListener("keydown", this.reportFirst, true);
    const { anchor, head } = view.state.selection.main;
    leftAt.set(attrs.note.id, { top: this.wasViewing ? viewTop(this.dom!) : editorTop(view), anchor, head });
    view.destroy();
  }

  private syncText(text: string) {
    if (text === this.text) return;
    const { changes, typed } = synced(this.text, text, this.unreported);
    this.text = text;
    this.unreported = typed;
    if (!changes.empty) this.editor!.dispatch({ changes, annotations: [remote.of(true), Transaction.addToHistory.of(false)] });
  }

  /**
   * Shown, it gets the focus, unless a search is on and the view wasn't clicked to edit: the search
   * field keeps it, and a phone keeps its keyboard down. Hidden, the view gets it, for the keyboard
   * to scroll it; likewise, not from the search field.
   */
  private showOrHide(attrs: NoteEditorAttrs) {
    if (attrs.viewing === this.wasViewing) return;
    this.wasViewing = attrs.viewing;
    const view = this.editor!;
    if (attrs.viewing) {
      const editing = view.hasFocus;
      view.contentDOM.blur();
      if (editing || !attrs.find) this.dom!.querySelector<HTMLElement>(".mdview")?.focus({ preventScroll: true });
      return;
    }
    view.requestMeasure();
    const caret = this.caretOnShow;
    this.caretOnShow = undefined;
    if (caret !== undefined && caret <= view.state.doc.length) {
      view.dispatch({ selection: { anchor: caret }, effects: EditorView.scrollIntoView(caret, { y: "center" }) });
    } else if (this.anchor && this.anchor.pos <= view.state.doc.length) {
      view.dispatch({ effects: EditorView.scrollIntoView(this.anchor.pos, { y: "start", yMargin: Math.max(0, this.anchor.offset) }) });
    }
    if (caret === undefined && attrs.find) return;
    view.focus();
  }

  private removeMergeMark(lineStart: number) {
    const view = this.editor!;
    const change = removedMergeMark(view.state.doc.toString(), lineStart);
    if (change) view.dispatch({ changes: change, userEvent: "delete" });
  }

  private toggleTask(marker: number) {
    const view = this.editor!;
    const change = toggledTask(view.state.doc.toString(), marker);
    if (change) view.dispatch({ changes: change, userEvent: "input" });
  }

  private showFind(attrs: NoteEditorAttrs) {
    const view = this.editor!;
    const matches = attrs.find?.matches ?? [];
    const current = attrs.find?.current ?? -1;
    if (matches !== this.lastMatches || current !== this.lastCurrent) {
      this.lastMatches = matches;
      this.lastCurrent = current;
      view.dispatch({ effects: setMatches.of({ matches, current }) });
    }
    if (!attrs.find || attrs.find.jump === this.lastJump) return;
    this.lastJump = attrs.find.jump;
    const match = matches[current];
    if (!match || match.end > view.state.doc.length) return;
    view.dispatch({
      selection: { anchor: match.start, head: match.end },
      effects: EditorView.scrollIntoView(match.start, { y: "center" }),
    });
  }

  view({ attrs }: m.Vnode<NoteEditorAttrs>): m.Children {
    const note = attrs.note;
    // Through the CSSOM, which the CSP allows: the editor (its shadow root too) and the view use these.
    return m("section.editor", { style: { "--font-note": attrs.noteFont ?? "", "--font-mono": attrs.monoFont ?? "" } }, [
      note.error ? m(".banner.error", "Not saved on the server: " + note.error.message + " Your text is kept on this device.") : null,
      note.metaError ? m(".banner.error", "A change to the tags or options was refused by the server: " + note.metaError.message) : null,
      attrs.find ? findBar(attrs.find) : null,
      attrs.publishing ? m(PublishPanel, { noteId: note.id, token: attrs.publishing.token, onClose: attrs.publishing.onClose }) : null,
      attrs.formatting && attrs.markdown && !attrs.viewing ? formatBar(() => this.editor, this.imageError) : null,
      m(".cmhost" + (attrs.viewing ? ".hidden" : "")),
      attrs.viewing ? m(MarkdownView, {
        text: note.text,
        monospace: attrs.monospace,
        find: attrs.find,
        anchor: this.anchor,
        onToggleTask: (marker: number) => this.toggleTask(marker),
        onRemoveMergeMark: (lineStart: number) => this.removeMergeMark(lineStart),
        onEditAt: (pos: number) => {
          this.caretOnShow = pos;
          attrs.onView(false);
        },
      }) : null,
      m(TagEditor, { tags: attrs.tags, tagOptions: attrs.tagOptions, knownTags: attrs.knownTags, onAdd: attrs.onAddTag, onRemove: attrs.onRemoveTag }),
    ]);
  }
}

/** One undoable edit; the selection stays over the same text. */
function toggleStyle(view: EditorView, style: InlineStyle): boolean {
  const { main } = view.state.selection;
  const edit = toggleInline(view.state.doc.toString(), main.from, main.to, style);
  view.dispatch({ changes: edit.changes, selection: { anchor: edit.anchor, head: edit.head }, scrollIntoView: true, userEvent: "input" });
  return true;
}

const FORMATS: { icon: IconName; label: string; title: string; run: (view: EditorView) => boolean }[][] = [
  [
    { icon: "bold", label: "Bold", title: "Bold (Ctrl+B)", run: (view) => toggleStyle(view, "bold") },
    { icon: "italic", label: "Italic", title: "Italic (Ctrl+I)", run: (view) => toggleStyle(view, "italic") },
  ],
  [
    { icon: "list", label: "Bullets", title: "Bullet list (Ctrl+Shift+8)", run: (view) => makeList(view, "bullet") },
    { icon: "list-ordered", label: "Numbers", title: "Numbered list (Ctrl+Shift+7)", run: (view) => makeList(view, "number") },
    { icon: "list-todo", label: "Tasks", title: "Task list (Ctrl+Shift+9)", run: (view) => makeList(view, "task") },
  ],
  [
    { icon: "indent-decrease", label: "Outdent", title: "Remove indent (Shift+Tab)", run: indentLess },
    { icon: "indent-increase", label: "Indent", title: "Add indent (Tab)", run: indentMore },
  ],
];

/**
 * Formatting a Markdown note without typing its marks: easier on a phone, with no Tab key. Its
 * buttons never take the focus: a phone's keyboard stays up, the selection stays. Images last:
 * the picker opens without the editor's focus, which would bring a phone's keyboard up under it.
 */
function formatBar(editor: () => EditorView | undefined, onImageError: (message: string) => void): m.Children {
  return m(".formatbar", { role: "toolbar", "aria-label": "Formatting" }, [
    ...FORMATS.map((group) => m(".formatgroup", group.map((format) =>
      m("button.formatbutton", {
        type: "button",
        title: format.title,
        onmousedown: (e: MouseEvent) => e.preventDefault(),
        onclick: () => {
          const view = editor();
          if (!view) return;
          format.run(view);
          view.focus();
        },
      }, [icon(format.icon), m("span", format.label)])))),
    Platform.canPickImages() ? m(".formatgroup", m("button.formatbutton", {
      type: "button",
      title: "Insert images",
      onmousedown: (e: MouseEvent) => e.preventDefault(),
      onclick: () => {
        const view = editor();
        if (view) pickImages(view, onImageError);
      },
    }, [icon("image"), m("span", "Image")])) : null,
  ]);
}

/** The line at the top of the editor, and how far below the top it starts (negative: partly scrolled off). */
function editorTop(view: EditorView): ScrollAnchor {
  const rect = view.scrollDOM.getBoundingClientRect();
  const pos = view.posAtCoords({ x: rect.left + rect.width / 2, y: rect.top + 1 }, false);
  const line = view.lineBlockAt(pos);
  return { pos: line.from, offset: view.documentTop + line.top - rect.top };
}

function optionsKey(attrs: NoteEditorAttrs): string {
  return attrs.monospace + " " + attrs.nowrap + " " + attrs.markdown;
}

function options(attrs: NoteEditorAttrs): Extension {
  return [
    attrs.nowrap ? [] : EditorView.lineWrapping,
    EditorView.editorAttributes.of({ class: attrs.monospace ? "monospace" : "" }),
    attrs.markdown ? [markdownStyle, taskShorthandInput, markdownPaste, styleKeymap] : [],
  ];
}

function findBar(find: FindAttrs): m.Children {
  const capped = find.matches.length > MAX_MATCHES;
  const count = capped ? MAX_MATCHES + "+" : String(find.matches.length);
  let label: string;
  if (find.matches.length === 0) label = find.byTag ? "Matched by a tag" : "No match in this note";
  else if (find.current < 0) label = count + (find.matches.length > 1 ? " matches" : " match");
  else label = "Match " + (find.current + 1) + " of " + count;
  const none = find.matches.length === 0;
  return m(".findbar", [
    none ? null : iconButton("chevron-up", "Previous match (Shift+Enter)", () => find.onStep(-1)),
    none ? null : iconButton("chevron-down", "Next match (Enter)", () => find.onStep(1)),
    m("span.findcount", label),
    m("span.spacer"),
    iconButton("x", "Clear the search", find.onClear),
  ]);
}
