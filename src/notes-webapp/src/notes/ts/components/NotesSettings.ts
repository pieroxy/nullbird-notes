import m from "mithril";
import { ApiEndpoints } from "../../../common/ts/auto/ApiEndpoints";
import { NoteDefaults } from "../../../common/ts/auto/api-types";
import { session } from "../sync/Session";
import { Auth } from "../../../common/ts/utils/Auth";
import { Platform } from "../../../common/ts/utils/Platform";
import { ImportNotes } from "./ImportNotes";
import { MailToNoteSection } from "./MailToNoteSection";
import { PageSection } from "../../../common/ts/components/SectionedPage";
import { notify } from "../../../common/ts/components/Toasts";
import { VaultSection } from "./VaultSection";

/** The Notes app's own sections of Settings (see AccountPage): one instance per page opened. */
export class NotesSettings {
  private addingGuide = false;

  readonly sections: PageSection[] = [
    { id: "notes", title: "Notes", render: () => this.notes() },
    // Export and import only: where neither is possible (see Platform), it has nothing to show.
    ...(Platform.canExport() || Platform.canImport() ? [{ id: "data", title: "Your notes", render: () => this.data() }] : []),
    { id: "mailtonote", title: "Mail to note", render: () => m(MailToNoteSection) },
    { id: "vault", title: "Protected notes", render: () => m(VaultSection) },
  ];

  /** What notes get when neither they nor their tags say otherwise (see NoteOptions): synced, for every device. */
  private notes(): m.Children {
    const engine = session.engine;
    const intro = [
      m("h2", "Defaults"),
      m("p.muted", "What your notes get unless they, or one of their tags, say otherwise. Changing it changes every note that"
        + " follows it, as tags do."),
    ];
    if (!engine || session.phase !== "active") {
      return [...intro, m("p", session.phase === "elsewhere" ? "Your notes are open in another tab: change these there."
        : session.phase === "failed" ? "Your notes couldn't be opened on this device." : "Opening your notes…"), this.guide()];
    }
    const defaults = engine.noteDefaults();
    const flag = (key: keyof NoteDefaults, label: string, on: boolean, about: string) => m("label.checkfield", [
      m("input", {
        type: "checkbox",
        checked: on,
        onchange: (e: Event) => engine.setNoteDefaults({ ...engine.noteDefaults(), [key]: (e.target as HTMLInputElement).checked }),
      }),
      m("span", [m("strong", label), ": " + about]),
    ]);
    return [
      ...intro,
      flag("markdown", "Markdown", defaults.markdown === true, "rendered as Markdown."),
      flag("monospace", "Fixed-width font", defaults.monospace === true, "for code, tables and ASCII art."),
      flag("wrap", "Wrap long lines", defaults.wrap !== false, "or scroll sideways to read them."),
      this.guide(),
    ];
  }

  /** The guide (see GuideService), added again as new notes: those the user has stay as they are. */
  private guide(): m.Children {
    return [
      m("h2", "Guide"),
      m("p.muted", "Notes explaining the app, tagged nullbird-notes. Adding them again leaves the ones you have as they are."),
      m(".buttons", m("button.secondary", {
        type: "button",
        disabled: this.addingGuide,
        onclick: () => {
          this.addingGuide = true;
          ApiEndpoints.AddGuide.call({})
            .then((result) => notify(result.added === 1 ? "Added 1 note." : "Added " + result.added + " notes."))
            .catch((err: Error) => notify(err.message))
            .finally(() => (this.addingGuide = false));
        },
      }, "Add the guide again")),
    ];
  }

  private data(): m.Children {
    return [
      Platform.canExport() ? this.exportPart() : null,
      Platform.canImport() ? this.importPart() : null,
    ];
  }

  private exportPart(): m.Children {
    const pending = session.engine?.status().pending ?? 0;
    return [
      m("h2", "Export"),
      m("p", "Downloads all your notes as a .zip file, laid out as Simplenote's export: a .txt file per note, "
        + "plus source/notes.json with every note, its tags and dates, deleted notes included."),
      pending > 0 ? m("p.warning", pending + (pending > 1 ? " notes have" : " note has")
        + " changes not synced yet: the export has " + (pending > 1 ? "them" : "it") + " as last synced.") : null,
      // A plain link: the server answers with a download, the page stays.
      m("a.button", { href: "/export?user=" + encodeURIComponent(Auth.getUsername() ?? ""), download: "" }, "Export my notes"),
    ];
  }

  private importPart(): m.Children {
    return [
      m("h2", "Import"),
      m("p", "Adds the notes of an export to yours: this app's or Simplenote's, the .zip file or the notes.json in it. "
        + "You see what it would do before running it."),
      m("p.muted", "Notes you already have are skipped: the same note (by its ID), or the same text. "
        + "Nothing of yours is changed or deleted."),
      m(ImportNotes),
    ];
  }
}
