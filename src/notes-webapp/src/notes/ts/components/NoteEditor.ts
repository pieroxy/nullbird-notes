import m from "mithril";
import { TagOptions } from "../../../common/ts/auto/api-types";
import { iconButton } from "../../../common/ts/components/Icons";
import { ContentEditor, InsertCommand } from "../../../common/ts/editor/ContentEditor";
import { ViewFind } from "../../../common/ts/editor/MarkdownView";
import { LocalNote } from "../../../common/ts/sync/LocalNote";
import { MAX_MATCHES } from "../../../common/ts/utils/Search";
import { PublishPanel } from "./PublishPanel";
import { TagEditor } from "./TagEditor";

/** While a search is active. */
export interface FindAttrs extends ViewFind {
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
  insertCommand?: InsertCommand;
  /** An image pasted, dropped or picked couldn't be read. */
  onImageError: (message: string) => void;
}

/** The open note: its text (see ContentEditor), what the notes show above it, and its tags. */
export const NoteEditor: m.Component<NoteEditorAttrs> = {
  view: ({ attrs }) => {
    const note = attrs.note;
    // Through the CSSOM, which the CSP allows: the editor (its shadow root too) and the view use these.
    return m("section.editor", { style: { "--font-note": attrs.noteFont ?? "", "--font-mono": attrs.monoFont ?? "" } }, [
      note.error ? m(".banner.error", "Not saved on the server: " + note.error.message + " Your text is kept on this device.") : null,
      note.metaError ? m(".banner.error", "A change to the tags or options was refused by the server: " + note.metaError.message) : null,
      attrs.find ? findBar(attrs.find) : null,
      attrs.publishing ? m(PublishPanel, { noteId: note.id, token: attrs.publishing.token, onClose: attrs.publishing.onClose }) : null,
      m(ContentEditor, {
        id: note.id,
        text: note.text,
        monospace: attrs.monospace,
        nowrap: attrs.nowrap,
        markdown: attrs.markdown,
        viewing: attrs.viewing,
        onView: attrs.onView,
        onEdit: attrs.onEdit,
        find: attrs.find,
        formatting: attrs.formatting,
        insertCommand: attrs.insertCommand,
        onImageError: attrs.onImageError,
      }),
      m(TagEditor, { tags: attrs.tags, tagOptions: attrs.tagOptions, knownTags: attrs.knownTags, onAdd: attrs.onAddTag, onRemove: attrs.onRemoveTag }),
    ]);
  },
};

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
