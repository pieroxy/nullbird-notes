import m from "mithril";
import { ApiEndpoints } from "../../../common/ts/auto/ApiEndpoints";
import { MailToNoteEntry, MailToNoteResult, MailToNoteStatus, TagOptions } from "../../../common/ts/auto/api-types";
import { session } from "../sync/Session";
import { isValidTag, tagsOf } from "../../../common/ts/sync/Metadata";
import { inOrder, NO_FILTER, tagCounts } from "../utils/TagFilter";
import { protectingTag } from "../utils/NoteOptions";
import { normalizeTag } from "../../../common/ts/utils/TagTree";
import { CopyableText } from "../../../common/ts/components/CopyableText";
import { TagEditor } from "./TagEditor";
import { ask, notify } from "../../../common/ts/components/Toasts";

/** The user's tags, in their order, and how each looks: what the tag editors suggest. */
function knownTags(): { tags: string[]; options: { [tag: string]: TagOptions } } {
  const engine = session.engine;
  if (!engine) return { tags: [], options: {} };
  const counts = tagCounts(NO_FILTER, engine.list().map(tagsOf));
  return { tags: inOrder(counts, engine.tagOrder(counts.map((count) => count.tag))).map((count) => count.tag), options: engine.allTagOptions() };
}

function formatDate(iso: string | undefined): string {
  return iso ? new Date(iso).toLocaleDateString(undefined, { dateStyle: "medium" }) : "";
}

/** The server can't encrypt: mail becomes a note in clear, whatever its tags say. */
function inClear(tags: string[], known: ReturnType<typeof knownTags>): m.Children {
  const tag = protectingTag(tags, known.options);
  return tag ? m("p.warning", { role: "alert" }, "\"" + tag + "\" says New notes are password protected, but mail becomes a note in"
    + " clear: the server can't encrypt it.") : null;
}

/**
 * My Account › Mail to note: the user's addresses, each with the tags its notes get. A tag added or
 * removed on an address is saved at once.
 */
export class MailToNoteSection implements m.ClassComponent {
  private status?: MailToNoteStatus;
  private loadError?: string;
  private busy = false;
  /** The new address's tags. */
  private draft: string[] = [];

  oninit() {
    this.load();
  }

  private load() {
    ApiEndpoints.MailToNote.call({})
      .then((status) => {
        this.status = status;
        this.loadError = undefined;
      })
      .catch((err: Error) => (this.loadError = err.message));
  }

  view(): m.Children {
    const status = this.status;
    if (!status) return [m("h2", "Mail to note"), this.loadError ? m("p.errormessage", { role: "alert" }, this.loadError) : m("p.muted", "Loading…")];
    const known = knownTags();

    return m(".mailtonote", [
      m("h2", "Mail to note"),
      status.available
        ? m("p.muted", "Mail sent to one of these addresses becomes a note, with the address's tags. "
          + "Anyone who knows an address can add notes to your account: delete it if it leaks.")
        : m("p.muted", "This server doesn't receive mail: your administrator can turn it on."),
      status.addresses.length > 0 ? m("ul.mailaddresses", status.addresses.map((entry) => this.address(entry, known))) : null,
      status.available ? this.creation(status, known) : null,
    ]);
  }

  private address(entry: MailToNoteEntry, known: ReturnType<typeof knownTags>): m.Children {
    return m("li", { key: entry.id }, [
      entry.address
        ? m(CopyableText, {
          text: entry.address, kind: "mailaddress",
          hint: "Created " + formatDate(entry.createdAt) + ".", selectedHint: "Selected: copy it with Ctrl+C or ⌘C.",
        })
        : m("p.muted", "Created " + formatDate(entry.createdAt) + ". Unused while the server doesn't receive mail."),
      m(TagEditor, {
        tags: entry.tags, tagOptions: known.options, knownTags: known.tags,
        onAdd: (tag) => {
          tag = normalizeTag(tag);
          if (!isValidTag(tag)) return false;
          if (!entry.tags.includes(tag)) this.saveTags(entry, [...entry.tags, tag]);
          return true;
        },
        onRemove: (tag) => this.saveTags(entry, entry.tags.filter((t) => t !== tag)),
      }),
      inClear(entry.tags, known),
      m(".buttons", m("button.secondary", { type: "button", disabled: this.busy, onclick: () => void this.remove(entry) }, "Delete")),
    ]);
  }

  private creation(status: MailToNoteStatus, known: ReturnType<typeof knownTags>): m.Children {
    return [
      m("h3", "New address"),
      m("p.muted", "The tags its notes will get. You can change them later."),
      m(".newaddress", m(TagEditor, {
        tags: this.draft, tagOptions: known.options, knownTags: known.tags,
        onAdd: (tag) => {
          tag = normalizeTag(tag);
          if (!isValidTag(tag)) return false;
          if (!this.draft.includes(tag)) this.draft = [...this.draft, tag];
          return true;
        },
        onRemove: (tag) => (this.draft = this.draft.filter((t) => t !== tag)),
      })),
      inClear(this.draft, known),
      m(".buttons", m("button", { type: "button", disabled: this.busy, onclick: () => this.create() }, "Create address")),
      status.addresses.length >= status.max ? m("p.muted", "That's " + status.max + " addresses: the most you can have.") : null,
    ];
  }

  private saveTags(entry: MailToNoteEntry, tags: string[]) {
    // Shown at once; put back if refused (see act).
    entry.tags = tags;
    this.act(ApiEndpoints.SetMailToNoteTags.call({ id: entry.id, tags }), "The tags couldn't be saved.");
  }

  private create() {
    this.act(ApiEndpoints.CreateMailToNote.call({ tags: this.draft }), "The address couldn't be created.", () => (this.draft = []));
  }

  private async remove(entry: MailToNoteEntry) {
    const what = entry.address ?? "this address";
    if (!await ask("Delete " + what + "? Mail sent to it will be refused.", { action: "Delete", danger: true })) return;
    this.act(ApiEndpoints.DeleteMailToNote.call({ id: entry.id }), "The address couldn't be deleted.");
  }

  /** Reloaded however it went: the list shows what's saved. */
  private act(call: Promise<MailToNoteResult>, failure: string, done?: () => void) {
    this.busy = true;
    call
      .then((result) => {
        if (result.ok) done?.();
        else notify(result.error ?? failure);
      })
      .catch((err: Error) => notify(err.message))
      .finally(() => {
        this.busy = false;
        this.load();
      });
  }
}
