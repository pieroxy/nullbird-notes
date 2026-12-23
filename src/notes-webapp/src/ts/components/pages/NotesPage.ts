import m from "mithril";
import { LocalNote } from "../../sync/LocalNote";
import { isOn, MARKDOWN, MONOSPACE, NOWRAP, optionsOf, PINNED, publishedToken, retagged, STAR_BREAK, STAR_RANK, tagsOf } from "../../sync/Metadata";
import { moveStar, starOrder } from "../../utils/StarOrder";
import { activeSort, AppliedOptions, appliedOptions, decidingTags, defaultFlag, FlagKey, fromTags, ownValueFor, protectingTag, SortOrder } from "../../utils/NoteOptions";
import { tagFontValue, useTagFonts } from "../../utils/Fonts";
import { compareNotes } from "../../sync/Outcomes";
import { movesFor } from "../../sync/TagOrder";
import { isUnder, nearest, parentOf, siblingsOf, withSiblingMoved } from "../../utils/TagTree";
import { reportPendingEdits } from "../../sync/PendingEdits";
import { session } from "../../sync/Session";
import { SyncEngine } from "../../sync/SyncEngine";
import { Auth } from "../../utils/Auth";
import { refreshFontsOnce } from "../../utils/Fonts";
import { shortDate, titleAndExcerpt } from "../../utils/format";
import { Endpoints } from "../../utils/navigation/Endpoints";
import { Routing } from "../../utils/navigation/Routing";
import { loadLayout, PaneLayout, resetWidth, saveLayout, SidePane, tagsShown, toggleList, toggleTags, withWidth } from "../../utils/PaneLayout";
import { findMatches, fold, matches as searchMatches, MAX_MATCHES, parseQuery, Range, SearchIndex, snippet } from "../../utils/Search";
import { loadViewing, saveViewing } from "../../utils/ViewMode";
import { loadLastNote, saveLastNote } from "../../utils/LastNote";
import { onSwipe, SwipeDrag } from "../../utils/Swipe";
import { EMOJI_HELPER, loadChoice } from "../../utils/Appearance";
import { emojiHelperShown, TOUCH } from "../../utils/Emoji";
import { noteHasMergeMark, retainMergeMarks } from "../../utils/MergeMarks";
import { EmojiPicker } from "../EmojiPicker";
import { inOrder, isActive, loadFilter, matches, NO_FILTER, saveFilter, TagCount, TagFilter, tagCounts, toggle, visibleTags } from "../../utils/TagFilter";
import { Dropdown } from "../Dropdown";
import { icon, iconButton, IconName } from "../Icons";
import { FindAttrs, NoteEditor } from "../NoteEditor";
import { NoteList } from "../NoteList";
import { noteSearch } from "../NoteSearch";
import { phaseStatus, SyncStatusIndicator } from "../SyncStatusIndicator";
import { TagPanel, tagSearch } from "../TagPanel";
import { StarOrderDialog } from "../StarOrderDialog";
import { TagSettings } from "../TagSettings";
import { ask, notify } from "../Toasts";
import { TrashedNote } from "../TrashedNote";
import { HistoryView } from "../HistoryView";
import { noteStripes } from "../../utils/TagLook";
import { TagOptions } from "../../auto/api-types";
import { AbstractPage } from "./AbstractPage";
import { AccountStorage } from "../../utils/AccountStorage";
import { vault } from "../../sync/Vault";
import { titleLine } from "../../utils/VaultCrypto";
import { VaultDialog, VaultDialogMode } from "../VaultDialog";

/** As in style.scss: one pane at a time. */
const NARROW = "(max-width: 700px)";
const TAGS_SHORTCUT = "Ctrl+Shift+[";
const LIST_SHORTCUT = "Ctrl+Shift+]";
const VIEW_SHORTCUT = "Ctrl+Shift+E";

type Drawer = "list" | "tags";

/** What's under each pane's bar; each keyed, as the bars are. */
interface PaneContents {
  tags: m.Children;
  list: m.Children;
  note: m.Children;
}

/**
 * The tags, the note list filtered on them and the search, then the selected note. On wide screens,
 * the tags and the list can be closed and resized. On narrow ones, one at a time: the note, or the
 * list over it, or the tags over the list (see drawer).
 * Opens the user's notes (see NotesSession) if they aren't yet.
 */
export interface NotesPageAttrs {
  /** From the route: /note/:id. Absent at /. */
  id?: string;
}

export class NotesPage extends AbstractPage<NotesPageAttrs> {
  /** The route's note, but set at once: the route follows a little later (see select). */
  private selectedId?: string;
  /** The route's note as last seen, to tell its changes (Back, Forward) from select's. */
  private routeId?: string;
  private panesElement?: HTMLElement;
  private stopSwipe?: () => void;
  /** What a drawer swipe styled inline, and when that goes (see drawerSwipe). */
  private swipeStyled: HTMLElement[] = [];
  private swipeClear?: ReturnType<typeof setTimeout>;
  /** The tags closing, their pick done (see pickInTags). */
  private tagsClose?: ReturnType<typeof setTimeout>;
  private filter: TagFilter = NO_FILTER;
  private tagSearch = "";
  /** Not kept across reloads, unlike the tag filter: a search is a quick lookup. */
  private search = "";
  /** The search shows the notes of hidden tags too, as asked: until it's cleared. */
  private searchHidden = false;
  private readonly searchIndex = new SearchIndex();
  /** The selected match in the open note, -1 before stepping to any. */
  private matchIndex = -1;
  /** Bumped to make the editor select the current match. */
  private jump = 0;
  /** Its match count, for stepping from outside its render. */
  private matchCount = 0;
  /**
   * Narrow screens: the pane shown over the open note, or over the list for the tags. Each one
   * opened is a history entry, for Back to close it (see openDrawer).
   */
  private get drawer(): Drawer | undefined {
    return (history.state as { drawer?: Drawer } | null)?.drawer;
  }
  private layout: PaneLayout = loadLayout();
  /** The open note's publish panel shown. */
  private publishing = false;
  /** The open note's history shown, over the page (see HistoryView). */
  private history = false;
  /** The tag whose settings are open (see TagSettings). */
  private tagSettings?: string;
  /** The dialog to order the starred notes shown. */
  private starOrdering = false;
  /** The fonts the tags use, as last given to useTagFonts. */
  private tagFonts = "";
  /** The engine whose tag events the filter follows, and how to stop. */
  private following?: { engine: SyncEngine; stop: () => void };
  /** The formatting stripe shown over Markdown notes being edited; kept on this device. */
  private formatting = loadFormatting();
  private insertCommand?: { text: string; focus: boolean; seq: number };
  /** The notes shown rendered, kept on this device (see ViewMode). */
  private viewing = new Set<string>();
  /** The vault's dialog, and what to do once it's unlocked. */
  private vaultDialog?: { mode: VaultDialogMode; then?: () => void };
  private stopLockListener?: () => void;
  /** By physical key: [ and ] move around on other keyboard layouts. Cmd too, for macOS webviews: browsers keep Cmd+Shift+[ for tabs. */
  private readonly onKeyDown = (e: KeyboardEvent) => {
    if (this.onSearchKey(e)) {
      e.preventDefault();
      m.redraw();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.code === "KeyE") {
      const selected = this.selectedId ? this.engine?.get(this.selectedId) : undefined;
      if (selected && this.canView(selected)) {
        this.setViewing(selected.id, !this.viewing.has(selected.id));
        e.preventDefault();
        m.redraw();
      }
      return;
    }
    if (!(e.ctrlKey || e.metaKey) || !e.shiftKey || e.altKey || matchMedia(NARROW).matches) return;
    if (e.code === "BracketLeft") this.setLayout(toggleTags(this.layout));
    else if (e.code === "BracketRight") this.setLayout(toggleList(this.layout));
    else return;
    e.preventDefault();
    m.redraw();
  };

  /** At / (a start, the way back from another page), the note open last, in place of / in the history. */
  oninit({ attrs }: m.Vnode<NotesPageAttrs>) {
    this.followRoute(attrs.id);
    document.addEventListener("keydown", this.onKeyDown);
    // Searched texts are kept folded: protected ones mustn't outlive the unlock.
    this.stopLockListener = vault.onLock(() => this.searchIndex.retain(new Set()));
    const username = Auth.getUsername();
    if (username) {
      const last = attrs.id === undefined ? loadLastNote(username) : undefined;
      if (last) this.select(last, true);
      this.filter = loadFilter(username);
      this.viewing = loadViewing(username);
      void session.open(username);
      refreshFontsOnce();
    }
  }

  onbeforeupdate({ attrs }: m.Vnode<NotesPageAttrs>) {
    this.followRoute(attrs.id);
  }

  /** The route changed by Back or Forward, or was loaded: its note opened. */
  private followRoute(id: string | undefined) {
    if (id === this.routeId) return;
    this.routeId = id;
    if (id !== this.selectedId) this.open(id);
  }

  /** The notes stay open, for the other pages. */
  onremove() {
    document.removeEventListener("keydown", this.onKeyDown);
    this.stopLockListener?.();
    this.stopSwipe?.();
    clearTimeout(this.swipeClear);
    clearTimeout(this.tagsClose);
    this.following?.stop();
    // Before it's judged empty: typing is reported a moment later (see NoteEditor).
    reportPendingEdits();
    if (this.selectedId) this.discardIfEmpty(this.selectedId);
  }

  private get engine(): SyncEngine | undefined {
    return session.engine;
  }

  getPageTitle(): string {
    const selected = this.selectedId ? this.engine?.get(this.selectedId) : undefined;
    const title = selected ? titleAndExcerpt(selected.text).title : "";
    return title ? title + " - Notes" : "Notes";
  }

  render(): m.Children {
    const engine = session.phase === "active" ? this.engine : undefined;
    const stored = engine && this.selectedId ? engine.get(this.selectedId) : undefined;
    const selected = stored && this.shown(stored);
    const layout = this.layout;
    // Narrow screens: the one pane shown.
    const shown = this.drawer ?? (this.selectedId ? "note" : "list");
    const classes = ".on" + shown + (shown === "list" && this.selectedId ? ".overnote" : "")
      + (tagsShown(layout) ? "" : ".notags") + (layout.list ? "" : ".nolist");
    // Set through the CSSOM, which the CSP allows, unlike style attributes.
    const widths = { "--tags-width": layout.tagsWidth + "px", "--list-width": layout.listWidth + "px" };
    const body = this.body();
    // Each pane has its own bar. Every button is always rendered; which ones show depends on the
    // screen width and the classes above (see style.scss).
    return m("main.notespage" + classes, { style: widths }, [
      // Keyed throughout: mithril refuses siblings some of which have keys and some not.
      m(".panes", {
        oncreate: ({ dom }: m.VnodeDOM) => {
          this.panesElement = dom as HTMLElement;
          this.stopSwipe = onSwipe(this.panesElement, (dir) => this.drawerSwipe(dir));
        },
      }, [
        m(".pane.tagpane", { key: "tags" }, [this.tagBar(engine), body.tags]),
        this.resizer("tags"),
        m(".pane.listpane", { key: "list" }, [this.listBar(engine), body.list]),
        this.resizer("list"),
        m(".pane.notepane", { key: "note" }, [this.noteBar(engine, selected), body.note]),
        // Narrow screens: dim what's under a drawer, the note or the list, and close it on a tap.
        m(".scrim.listscrim", { key: "listscrim", "aria-hidden": "true", onclick: () => this.closeDrawer() }),
        m(".scrim.tagscrim", { key: "tagscrim", "aria-hidden": "true", onclick: () => this.closeDrawer() }),
      ]),
      engine && this.tagSettings ? this.tagSettingsDialog(engine, this.tagSettings) : null,
      engine && this.starOrdering ? this.starOrderDialog(engine) : null,
      engine && selected && !selected.deleted && this.history ? this.historyView(engine, selected) : null,
      this.vaultDialog ? m(VaultDialog, {
        mode: this.vaultDialog.mode,
        onDone: () => {
          const then = this.vaultDialog?.then;
          this.vaultDialog = undefined;
          then?.();
        },
        onClose: () => (this.vaultDialog = undefined),
      }) : null,
    ]);
  }

  private tagBar(engine: SyncEngine | undefined): m.Children {
    return m("header.topbar.tagside", { key: "bar" }, [
      iconButton("panel-left-close", "Hide the tags (" + TAGS_SHORTCUT + ")", () => this.setLayout(toggleTags(this.layout)), "tagsclose"),
      engine ? tagSearch({
        search: this.tagSearch,
        onSearch: (search) => (this.tagSearch = search),
        onPick: () => {
          const first = visibleTags(this.tagCounts(engine), this.filter, this.tagSearch)[0];
          if (first) this.pickInTags(engine, toggle(this.filter, first.tag));
        },
      }) : m("span.spacer"),
      m("button.plain.done", { type: "button", onclick: () => this.closeDrawer() }, "Done"),
    ]);
  }

  /** On narrow screens, the status and menus too: the list may be all there is to see. */
  private listBar(engine: SyncEngine | undefined): m.Children {
    const filtering = isActive(this.filter);
    return m("header.topbar.listside", { key: "bar" }, [
      engine ? iconButton("panel-left-open", (filtering ? "Tags, filtering" : "Tags") + " (" + TAGS_SHORTCUT + ")", () => {
        if (matchMedia(NARROW).matches) this.openDrawer("tags");
        else this.setLayout(toggleTags(this.layout));
      }, "tagsbutton" + (filtering ? ".active" : "")) : null,
      iconButton("panel-left-close", "Hide the notes list (" + LIST_SHORTCUT + ")", () => this.setLayout(toggleList(this.layout)), "listclose"),
      engine ? noteSearch(this.searchAttrs()) : m("span.spacer"),
      m(".narrowonly", this.syncStatus()),
      engine ? iconButton("plus", "New note", () => this.newNote(engine), "new") : null,
      m(".narrowonly", engine ? [this.starMenu(engine, undefined), this.mainMenu(engine, undefined)] : null),
    ]);
  }

  /** The status is on the widest pane: it must never be cut. */
  private noteBar(engine: SyncEngine | undefined, selected: LocalNote | undefined): m.Children {
    const open = engine && selected && !selected.deleted ? selected : undefined;
    return m("header.topbar.noteside", { key: "bar" }, [
      iconButton("panel-left-open", "Show the notes list (" + LIST_SHORTCUT + ")", () => {
        if (matchMedia(NARROW).matches) this.openDrawer("list");
        else this.setLayout(toggleList(this.layout));
      }, "listopen"),
      this.syncStatus(),
      m(".narrowonly", engine ? iconButton("plus", "New note", () => this.newNote(engine), "new") : null),
      open && !(this.viewing.has(open.id) && this.canView(open)) && emojiHelperShown(loadChoice(EMOJI_HELPER), matchMedia(TOUCH).matches)
        ? m(EmojiPicker, {
          onPick: (emoji: string, done: boolean) => this.insert(emoji, done),
          onClose: () => this.insert("", true),
        })
        : null,
      // Markdown notes being edited only: the stripe's buttons all write Markdown.
      open && this.canView(open) && !this.viewing.has(open.id)
        ? m("button.icon.formattoggle" + (this.formatting ? ".active" : ""), {
          type: "button", title: "Formatting", "aria-label": "Formatting", "aria-pressed": String(this.formatting),
          onclick: () => this.setFormatting(!this.formatting),
        }, icon("type"))
        : null,
      // Next to the star, so that it stays in place when the formatting button comes and goes.
      open && this.canView(open)
        ? (this.viewing.has(open.id)
          ? iconButton("pencil", "Edit (" + VIEW_SHORTCUT + "), or Alt-click the text (⌥-click on a Mac)", () => this.setViewing(open.id, false), "viewtoggle")
          : iconButton("eye", "View (" + VIEW_SHORTCUT + ")", () => this.setViewing(open.id, true), "viewtoggle"))
        : null,
      engine ? this.starMenu(engine, open) : null,
      this.mainMenu(engine, open),
    ]);
  }

  /** Puts the on-screen keyboard away: what it was typing in slides under the drawer. */
  private openDrawer(drawer: Drawer) {
    if (drawer === this.drawer) return;
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    Routing.pushState({ drawer });
  }

  /** As Back does: the tags close onto what they opened over, the list onto the note. */
  private closeDrawer() {
    history.back();
  }

  /**
   * Narrow screens: to the right, the list over the note, or the tags over the list; to the left,
   * the drawer shown closes. The drawer follows the finger, then opens or closes as the release
   * says, through the inline styles that held it: they go once the classes say the same.
   */
  private drawerSwipe(dir: 1 | -1): SwipeDrag | undefined {
    if (!matchMedia(NARROW).matches || !this.panesElement || this.panesElement.querySelector(".tagpanel.reordering")) return undefined;
    const shown = this.drawer ?? (this.selectedId ? "note" : "list");
    let pane: Drawer;
    if (dir === 1 && shown !== "tags") pane = shown === "note" ? "list" : "tags";
    else if (dir === -1 && (shown === "tags" || (shown === "list" && this.selectedId))) pane = shown === "tags" ? "tags" : "list";
    else return undefined;
    const opening = dir === 1;
    this.clearSwipeStyles();
    const element = this.panesElement.querySelector<HTMLElement>(pane === "list" ? ".listpane" : ".tagpane");
    const scrim = this.panesElement.querySelector<HTMLElement>(pane === "list" ? ".listscrim" : ".tagscrim");
    if (!element || !scrim) return undefined;
    // From open to past the left edge, shadow included (see style.scss).
    const travel = element.getBoundingClientRect().width + 24;
    const openness = (dx: number) => Math.min(1, Math.max(0, (opening ? dx : travel + dx) / travel));
    const place = (open: number) => {
      element.style.transform = "translateX(" + (open - 1) * travel + "px)";
      scrim.style.opacity = String(open);
    };
    element.style.transition = scrim.style.transition = "none";
    element.style.visibility = "visible";
    this.swipeStyled = [element, scrim];
    return {
      move: (dx) => place(openness(dx)),
      end: (dx, velocity) => {
        // A flick decides, whatever the distance.
        const done = Math.abs(velocity) > 0.4 ? Math.sign(velocity) === dir : dx * dir > travel * 0.4;
        element.style.transition = scrim.style.transition = "";
        place(done === opening ? 1 : 0);
        if (done) {
          if (opening) this.openDrawer(pane);
          else this.closeDrawer();
        }
        this.swipeClear = setTimeout(() => this.clearSwipeStyles(), 300);
      },
    };
  }

  private clearSwipeStyles() {
    clearTimeout(this.swipeClear);
    for (const element of this.swipeStyled) {
      element.style.transform = element.style.transition = element.style.visibility = element.style.opacity = "";
    }
    this.swipeStyled = [];
  }

  private syncStatus(): m.Children {
    return this.engine ? m(SyncStatusIndicator, { status: this.engine.status(), onRetry: () => this.engine?.retryNow() }) : phaseStatus(session.phase);
  }

  /** With the open note's items first, if given. */
  private mainMenu(engine: SyncEngine | undefined, open: LocalNote | undefined): m.Children {
    return m(Dropdown, { label: "Menu", triggerClass: "icon", align: "right", trigger: icon("ellipsis") }, [
      engine && open ? [
        m(".menusection", "This note"),
        this.flagItem(engine, open, "hash", "Markdown", MARKDOWN),
        this.flagItem(engine, open, "code", "Fixed-width font", MONOSPACE),
        this.flagItem(engine, open, "wrap-text", "Wrap long lines", NOWRAP),
        m(".menuseparator"),
        vault.isProtected(engine.get(open.id) ?? open) ? null : menuItem("globe", publishedToken(open) ? "Published link…" : "Publish…", () => (this.publishing = true)),
        // Offline, said why on a click rather than just disabled.
        engine.status().state === "offline"
          ? menuItem("history", "History…", () => notify("The history is kept on the server: it can be seen once back online."), ".unavailable")
          : menuItem("history", "History…", () => (this.history = true)),
        menuItem("trash-2", "Delete note", () => this.deleteNote(engine, open.id), ".danger"),
        m(".menuseparator"),
      ] : null,
      engine ? menuItem("lock", "New password protected note", () => this.newProtectedNote(engine)) : null,
      vault.state() === "unlocked" ? menuItem("lock-open", "Lock protected notes", () => void vault.lock()) : null,
      engine ? m(".menuseparator") : null,
      menuItem("user-round-cog", "Settings", () => Routing.goToScreen(Endpoints.ACCOUNT)),
      Auth.isAdmin() ? menuItem("monitor-cog", "Administration", () => Routing.goToScreen(Endpoints.ADMIN)) : null,
    ]);
  }

  /**
   * Starring the open note, and the starred notes, in the user's order (see StarOrder): opening one
   * leaves the tags and the search as they are.
   */
  private starMenu(engine: SyncEngine, open: LocalNote | undefined): m.Children {
    const starred = !!open && isOn(open, PINNED);
    const notes = starOrder(engine.list());
    return m(Dropdown, { label: "Starred notes", triggerClass: "icon.starmenu" + (starred ? ".starred" : ""), align: "right", trigger: icon("star") }, [
      open ? [
        m("button.menuitem", { type: "button", onclick: () => engine.setStarred(open.id, !starred) },
          starred ? "Unstar this note" : "Star this note"),
        m(".menuseparator"),
      ] : null,
      notes.length > 0
        ? m(".starlist", notes.map((note, index) => [
          note.breakAbove && index > 0 ? m(".menuseparator") : null,
          m("button.menuitem", { type: "button", title: note.title, onclick: () => this.select(note.id) }, note.title),
        ]))
        : m("p.muted", "No starred notes yet."),
      notes.length > 1 ? [
        m(".menuseparator"),
        m("button.menuitem", { type: "button", onclick: () => (this.starOrdering = true) }, "Reorder…"),
      ] : null,
    ]);
  }

  private starOrderDialog(engine: SyncEngine): m.Children {
    return m(StarOrderDialog, {
      notes: starOrder(engine.list()),
      // From the notes as they are now, not as drawn.
      onMove: (id: string, by: number) => {
        for (const { id: moved, rank } of moveStar(starOrder(engine.list()), id, by)) engine.setOptionValue(moved, STAR_RANK, rank);
      },
      onBreak: (id: string, on: boolean) => engine.setOption(id, STAR_BREAK, on),
      onClose: () => (this.starOrdering = false),
    });
  }

  private tagSettingsDialog(engine: SyncEngine, tag: string): m.Children {
    // Unkeyed, as its siblings: mithril refuses a mix. One tag's settings close before another's open.
    return m(TagSettings, {
      tagName: tag,
      count: engine.tagNoteCount(tag),
      allTags: engine.allTagNames(),
      under: engine.allTagNames().filter((name) => name !== tag && isUnder(name, tag)).length,
      options: engine.allTagOptions()[tag],
      inherited: (pick) => {
        const parent = parentOf(tag);
        return parent === undefined ? {} : nearest(parent, engine.allTagOptions(), pick);
      },
      noteDefaults: engine.noteDefaults(),
      onOptions: (change: Partial<TagOptions>) => engine.setTagOptions(tag, { ...engine.allTagOptions()[tag], ...change }),
      onClose: () => (this.tagSettings = undefined),
      onRename: async (to: string) => {
        await engine.renameTag(tag, to);
        this.tagSettings = undefined;
      },
      onRemove: async () => {
        // Where they were, to put them back there on undo, if the user ordered their tags; and which
        // notes had which of it and the tags under it.
        const listed = this.tagCounts(engine).map((count) => count.tag);
        const ordered = engine.tagOrder(listed) !== undefined;
        const had = new Map([...engine.list(), ...engine.trashed()].map((note) => [note.id, tagsOf(note).filter((t) => isUnder(t, tag))]));
        const ids = await engine.deleteTag(tag);
        this.tagSettings = undefined;
        notify("Removed \"" + tag + "\" from " + (ids.length === 1 ? "1 note" : ids.length + " notes") + ".", () => {
          for (const id of ids) for (const t of had.get(id) ?? [tag]) engine.addTag(id, t);
          if (ordered) engine.moveTags(movesFor(listed));
        });
      },
    });
  }

  /** Restoring is an edit, undone from the toast; as a new note, one with the same tags. */
  private historyView(engine: SyncEngine, note: LocalNote): m.Children {
    // A protected note: its versions decrypted, and what's restored encrypted again.
    const isProtected = vault.isProtected(engine.get(note.id) ?? note);
    const edit = (id: string, text: string) => isProtected ? vault.edit(engine, id, text) : engine.edit(id, text);
    return m(HistoryView, {
      noteId: note.id,
      title: titleAndExcerpt(note.text).title,
      current: note.text,
      decode: isProtected ? (text: string) => vault.decrypt(text) : undefined,
      ...this.editorOptions(this.applied(engine, note)),
      onClose: () => (this.history = false),
      onRestore: (text: string, at: number) => {
        const before = note.text;
        edit(note.id, text);
        this.history = false;
        notify("Restored the version of " + shortDate(at) + ".", () => edit(note.id, before));
      },
      onRestoreAsNew: (text: string) => {
        const id = engine.create(tagsOf(note));
        if (isProtected) vault.addDraft(id);
        edit(id, text);
        this.history = false;
        if (this.filter.trash) this.setFilter(NO_FILTER);
        this.clearSearch();
        this.select(id);
        notify("Restored as a new note.");
      },
      onCopy: (text: string) => {
        navigator.clipboard.writeText(text)
          .then(() => notify("Copied."))
          .catch((err: Error) => notify("It couldn't be copied: " + err.message))
          .finally(() => m.redraw());
      },
    });
  }

  /** To the trash, undone from the notice. A note the server never had is just gone: no trash, no undo. */
  private deleteNote(engine: SyncEngine, id: string) {
    engine.delete(id);
    this.select(undefined, true);
    if (!engine.get(id)) return;
    notify("Moved to the trash.", () => {
      engine.restore(id).then(() => this.select(id), (err: Error) => notify("It couldn't be restored: " + err.message));
    });
  }

  /** Every note listed in the trash, deleted for good once confirmed. */
  private async emptyTrash(engine: SyncEngine, ids: string[]) {
    if (!ids.length || !await ask("Delete " + (ids.length === 1 ? "this note" : "these " + ids.length + " notes")
      + " forever? Their history goes too: they can't be brought back.", { action: "Delete forever", danger: true })) return;
    try {
      const gone = await engine.purge(ids);
      if (this.selectedId && !engine.get(this.selectedId)) this.select(undefined, true);
      const left = ids.length - gone;
      notify("Deleted " + (gone === 1 ? "1 note" : gone + " notes") + " forever."
        + (left > 0 ? " " + left + " not yet: their delete isn't on the server yet." : ""));
    } catch (err) {
      notify("The trash couldn't be emptied: " + (err as Error).message);
    }
  }

  /** Tags renamed or removed, here or on another device: the filter follows. */
  private followTagEvents(engine: SyncEngine) {
    if (this.following?.engine === engine) return;
    this.following?.stop();
    const stop = engine.onTagEvents((events) => {
      let tags = this.filter.tags;
      for (const event of events) tags = retagged(tags, event.from, event.to);
      if (tags !== this.filter.tags) this.setFilter({ ...this.filter, tags });
      if (this.tagSettings && events.some((event) => event.from === this.tagSettings)) this.tagSettings = undefined;
    });
    this.following = { engine, stop };
  }

  private body(): PaneContents {
    switch (session.phase) {
      case "idle":
      case "opening":
        return this.emptyPanes("Opening your notes…");
      case "failed":
        return this.emptyPanes("Your notes couldn't be opened on this device: " + session.failure);
      case "elsewhere":
        return this.emptyPanes([
          m("p", "Your notes are open in another tab."),
          m("button", { onclick: () => void session.takeOver() }, "Use them here"),
        ]);
      case "active":
        return this.panes(this.engine!);
    }
  }

  /** The panes, empty; {@code message} in the list, or in the note's pane while the list is closed. */
  private emptyPanes(message: m.Children): PaneContents {
    return {
      tags: m("aside.tagpanel", { key: "empty" }),
      list: m(".notelist", { key: "empty" }, m(".pagemessage", message)),
      note: m("section.editor", { key: "empty" }, this.layout.list ? null : m(".pagemessage", message)),
    };
  }

  private panes(engine: SyncEngine): PaneContents {
    this.followTagEvents(engine);
    const stored = this.selectedId ? engine.get(this.selectedId) : undefined;
    // A deleted note is shown in the trash only. One gone, as Back or a link may lead to, is replaced in the history.
    if (this.selectedId && (!stored || (stored.deleted && !this.filter.trash))) this.select(undefined, true);
    const selected = stored && this.shown(stored);
    const notes = engine.list().map((note) => this.shown(note));
    const trashed = engine.trashed().map((note) => this.shown(note));
    const tags = new Map([...notes, ...trashed].map((note) => [note.id, tagsOf(note)]));
    retainMergeMarks(new Set(tags.keys()));
    const tagOptions = engine.allTagOptions();
    const noteDefaults = engine.noteDefaults();
    // Each tag's place in the user's order, for the notes' stripes.
    const rank = new Map(this.tagCounts(engine).map((count, i) => [count.tag, i]));
    const merged = (note: LocalNote) => noteHasMergeMark(note.id, note.text);
    const hidden = hiddenTags(engine);
    const sort = activeSort(this.filter.tags, tagOptions, rank);
    this.keepTagFonts(tagOptions);
    const onFilter = (filter: TagFilter) => this.setFilter(filter);
    const terms = parseQuery(this.search);
    const folded = (note: LocalNote) => this.searchIndex.get(note.id, note.text);
    const found = (note: LocalNote) => searchMatches(terms, folded(note), tags.get(note.id)!.map(fold));
    if (terms.length > 0) this.searchIndex.retain(new Set(notes.map((note) => note.id)));
    const find = selected && terms.length > 0 ? this.findAttrs(findMatches(folded(selected), terms), found(selected)) : undefined;
    return {
      tags: m(TagPanel, {
        key: "tags",
        filter: this.filter,
        counts: this.tagCounts(engine),
        search: this.tagSearch,
        untaggedCount: notes.filter((note) => tags.get(note.id)!.length === 0).length,
        mergedCount: notes.filter(merged).length,
        trashCount: trashed.length,
        onChange: (filter: TagFilter) => this.pickInTags(engine, filter),
        onMove: (tag: string, index: number) => this.moveTag(engine, tag, index),
        onSettings: (tag: string) => (this.tagSettings = tag),
        tagOptions,
        onMoveBy: (tag: string, by: number) => {
          // From the order as it is now: the engine has the previous move already, the page may not show it yet.
          const siblings = siblingsOf(this.tagCounts(engine).map((count) => count.tag), tag);
          const at = siblings.indexOf(tag);
          const to = at + by;
          if (at >= 0 && to >= 0 && to < siblings.length) this.moveTag(engine, tag, to);
        },
      }),
      list: m(NoteList, {
        key: "list",
        notes: this.filter.trash ? trashed.filter((note) => terms.length === 0 || found(note))
          : this.sorted(notes.filter((note) => matches(this.filter, tags.get(note.id)!, merged(note), this.searchHidden && terms.length > 0 ? undefined : hidden)
            && (terms.length === 0 || found(note))), sort),
        onEmptyTrash: () => void this.emptyTrash(engine, trashed.filter((note) => terms.length === 0 || found(note)).map((note) => note.id)),
        // Searching, those of hidden tags that would match: said, and shown on request.
        hiddenMatches: terms.length > 0 && !this.searchHidden && hidden.size > 0 && !this.filter.trash
          ? notes.filter((note) => !matches(this.filter, tags.get(note.id)!, merged(note), hidden)
            && matches(this.filter, tags.get(note.id)!, merged(note)) && found(note)).length : 0,
        onShowHidden: () => (this.searchHidden = true),
        total: this.filter.trash ? trashed.length : notes.length,
        filter: this.filter,
        onFilter,
        ...this.searchAttrs(),
        snippetOf: terms.length > 0 ? (note: LocalNote) => snippet(this.searchIndex.blanked(note.id, note.text), folded(note), terms) : undefined,
        selectedId: this.selectedId,
        onSelect: (id: string) => this.select(id),
        tagOptions,
        stripesOf: (note: LocalNote) => noteStripes(tags.get(note.id)!, tagOptions, rank),
        isMarkdown: (note: LocalNote) => appliedOptions(optionsOf(note), tagsOf(note), tagOptions, rank, noteDefaults).markdown,
        isProtected: (note: LocalNote) => vault.isProtected(engine.get(note.id) ?? note),
      }),
      note: selected?.deleted
        ? m(TrashedNote, {
          key: "trashed " + selected.id,
          note: selected,
          ...this.editorOptions(this.applied(engine, selected)),
          loadText: () => engine.trashedText(selected.id).then((text) => vault.decrypt(text)),
          onRestore: async () => {
            await engine.restore(selected.id);
            notify("Restored.");
          },
          onPurge: async () => {
            const gone = await engine.purge([selected.id]);
            if (gone === 0) throw new Error("Not deleted on the server yet: try again once it's synced.");
            this.select(undefined, true);
            notify("Deleted forever.");
          },
        })
        : stored && selected && vault.isProtected(stored) && vault.plainOf(stored) === undefined
        ? this.lockedNote(stored)
        : selected
        ? m(NoteEditor, {
          key: selected.id,
          note: selected,
          tags: tagsOf(selected),
          ...this.editorOptions(this.applied(engine, selected)),
          viewing: this.viewing.has(selected.id) && this.canView(selected),
          onView: (viewing: boolean) => this.setViewing(selected.id, viewing),
          publishing: this.publishing ? { token: publishedToken(selected), onClose: () => (this.publishing = false) } : undefined,
          onEdit: (text: string) => stored && vault.isProtected(stored) ? vault.edit(engine, selected.id, text) : engine.edit(selected.id, text),
          onAddTag: (tag: string) => engine.addTag(selected.id, tag),
          onRemoveTag: (tag: string) => engine.removeTag(selected.id, tag),
          tagOptions,
          knownTags: [...rank.keys()],
          find,
          formatting: this.formatting,
          insertCommand: this.insertCommand,
          onImageError: (message: string) => notify(message),
        })
        : m("section.editor.none", { key: "none" }, m(".empty", "Select a note or create one.")),
    };
  }

  /** A zero-width flex item on the right border of its pane. */
  private resizer(pane: SidePane): m.Children {
    return m(".resizer." + pane + "resizer", {
      key: pane + "resizer",
      title: "Drag to resize, double-click to reset",
      onpointerdown: (e: PointerEvent) => this.startResize(pane, e),
      ondblclick: () => this.setLayout(resetWidth(this.layout, pane)),
    });
  }

  /** From the pane's rendered width, which a narrow window may have shrunk below its setting. */
  private startResize(pane: SidePane, e: PointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    const handle = e.currentTarget as HTMLElement;
    const paneElement = document.querySelector(pane === "tags" ? ".tagpanel" : ".notelist");
    if (!paneElement) return;
    const startWidth = paneElement.getBoundingClientRect().width;
    const startX = e.clientX;
    handle.setPointerCapture(e.pointerId);
    document.body.classList.add("resizing");
    const move = (event: PointerEvent) => {
      this.layout = withWidth(this.layout, pane, startWidth + event.clientX - startX, window.innerWidth);
      m.redraw();
    };
    const end = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", end);
      handle.removeEventListener("pointercancel", end);
      document.body.classList.remove("resizing");
      saveLayout(this.layout);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
  }

  /**
   * The note as the page shows it: a protected one decrypted while the vault is unlocked, its title
   * alone otherwise (see Vault).
   */
  private shown(note: LocalNote): LocalNote {
    if (!vault.isProtected(note)) return note;
    const plain = vault.plainOf(note);
    const text = plain ?? titleLine(note.text);
    return text === note.text ? note : { ...note, text };
  }

  /** A protected note that can't be shown: locked, being decrypted, or not decryptable. */
  private lockedNote(note: LocalNote): m.Children {
    const state = vault.state();
    return m("section.editor.lockednote", { key: "locked " + note.id }, m(".empty", [
      icon("lock"),
      state !== "unlocked"
        ? [
          m("p", "This note is password protected."),
          m("button", { type: "button", onclick: () => (this.vaultDialog = { mode: "open" }) }, "Unlock"),
        ]
        : vault.failedToDecrypt(note)
        ? m("p", "This note can't be decrypted with your vault: it may come from another one, or be damaged.")
        : m("p", "Decrypting…"),
    ]));
  }

  /** A new note, empty, protected from its first keystroke: once the vault is unlocked, created if need be. */
  private newProtectedNote(engine: SyncEngine) {
    const create = () => {
      if (this.filter.trash) this.setFilter(NO_FILTER);
      this.clearSearch();
      const id = engine.create(this.filter.tags);
      vault.addDraft(id);
      this.select(id);
    };
    if (vault.state() === "unlocked") create();
    else this.vaultDialog = { mode: "open", then: create };
  }

  private canView(note: LocalNote): boolean {
    return this.engine ? this.applied(this.engine, note).markdown : isOn(note, MARKDOWN);
  }

  /**
   * Puts {@code tag}, with the tags under it, at {@code index} among its siblings: the whole order
   * as the panel lists it, so that each tag stays right before those under it (see TagTree.treeOrder).
   */
  private moveTag(engine: SyncEngine, tag: string, index: number) {
    engine.moveTags(movesFor(withSiblingMoved(this.tagCounts(engine).map((count) => count.tag), tag, index)));
  }

  /** Each tag's place as the panel lists them (see NoteOptions.inUserOrder). */
  private rank(engine: SyncEngine): Map<string, number> {
    return new Map(this.tagCounts(engine).map((count, i) => [count.tag, i]));
  }

  /** Its options as they apply: its own, its tags', or the user's defaults (see NoteOptions). */
  private applied(engine: SyncEngine, note: LocalNote): AppliedOptions {
    return appliedOptions(optionsOf(note), tagsOf(note), engine.allTagOptions(), this.rank(engine), engine.noteDefaults());
  }

  private editorOptions(applied: AppliedOptions) {
    return {
      markdown: applied.markdown,
      monospace: applied.monospace,
      nowrap: applied.nowrap,
      noteFont: tagFontValue(applied.font, false),
      monoFont: tagFontValue(applied.monoFont, true),
    };
  }

  /**
   * A flag of the note's in the menu, as it applies, saying which tag it comes from. Toggling it
   * sets the note's own value, or unsets it when that's what its tags (or else the user's defaults)
   * say: it follows them again.
   */
  private flagItem(engine: SyncEngine, note: LocalNote, iconName: IconName, label: string, key: FlagKey): m.Children {
    const applied = this.applied(engine, note);
    // Wrapping is the option's reverse: "nowrap" on is the box off.
    const on = key === NOWRAP ? !applied.nowrap : applied[key === MARKDOWN ? "markdown" : "monospace"];
    const from = applied.from[key];
    const tagsSay = fromTags(key, decidingTags(tagsOf(note), this.rank(engine)), engine.allTagOptions()).value;
    return checkItem(iconName, label + (from ? " (from " + from + ")" : ""), on, (wanted) => {
      const value = key === NOWRAP ? !wanted : wanted;
      engine.setOptionValue(note.id, key, ownValueFor(value, tagsSay, defaultFlag(engine.noteDefaults(), key)));
    });
  }

  /** The list in the order the selected tags say (see NoteOptions.activeSort): pinned notes first, always. */
  private sorted(notes: LocalNote[], sort: SortOrder): LocalNote[] {
    if (sort === "modified") return notes;
    const key = sort === "created"
      ? (note: LocalNote) => -(note.info?.createdAt ?? note.editedAt)
      // A Markdown heading's marks aside: "# Apple pie" sorts as "Apple pie".
      : (note: LocalNote) => titleAndExcerpt(note.text).title.replace(/^#{1,6}\s+/, "").toLocaleLowerCase();
    return [...notes].sort((a, b) => {
      const pinned = Number(isOn(b, PINNED)) - Number(isOn(a, PINNED));
      if (pinned) return pinned;
      const ka = key(a);
      const kb = key(b);
      return ka < kb ? -1 : ka > kb ? 1 : compareNotes(a, b);
    });
  }

  /** Applied by the editor, which keeps its selection while the emoji picker has the focus. */
  private insert(text: string, focus: boolean) {
    this.insertCommand = { text, focus, seq: (this.insertCommand?.seq ?? 0) + 1 };
  }

  private setViewing(id: string, viewing: boolean) {
    if (viewing) this.viewing.add(id);
    else this.viewing.delete(id);
    const username = Auth.getUsername();
    if (username && this.engine) saveViewing(username, this.viewing, new Set(this.engine.list().map((note) => note.id)));
  }

  private setFormatting(on: boolean) {
    this.formatting = on;
    try {
      AccountStorage.setItem(FORMATTING_KEY, String(on));
    } catch {
      // Unavailable (private browsing, blocked site data): for this page only.
    }
  }

  private setLayout(layout: PaneLayout) {
    this.layout = layout;
    saveLayout(layout);
  }

  /** In the user's order, once they gave one; alphabetical until then. */
  private tagCounts(engine: SyncEngine): TagCount[] {
    const counts = tagCounts(this.filter, engine.list().map(tagsOf), hiddenTags(engine));
    return inOrder(counts, engine.tagOrder(counts.map((count) => count.tag)));
  }

  private searchAttrs() {
    return {
      search: this.search,
      onSearch: (search: string) => {
        this.search = search;
        this.matchIndex = -1;
        if (!search.trim()) this.searchHidden = false;
      },
      onStep: (direction: 1 | -1) => this.step(direction),
    };
  }

  private findAttrs(matches: Range[], found: boolean): FindAttrs {
    this.matchCount = Math.min(matches.length, MAX_MATCHES);
    if (this.matchIndex >= this.matchCount) this.matchIndex = this.matchCount - 1;
    return {
      matches, current: this.matchIndex, jump: this.jump, byTag: found && matches.length === 0,
      onStep: (direction) => this.step(direction),
      onClear: () => this.clearSearch(),
    };
  }

  /** To the next or previous match in the open note, round the end. */
  private step(direction: 1 | -1) {
    if (!this.selectedId || this.matchCount === 0) return;
    const count = this.matchCount;
    this.matchIndex = direction > 0 ? (this.matchIndex + 1) % count : this.matchIndex <= 0 ? count - 1 : this.matchIndex - 1;
    this.jump++;
  }

  private clearSearch() {
    this.search = "";
    this.matchIndex = -1;
    this.searchHidden = false;
  }

  /**
   * Ctrl/Cmd+K: to the search field. F3, Ctrl/Cmd+G: to the next match (with Shift, the previous).
   * @return whether {@code e} was one of them.
   */
  private onSearchKey(e: KeyboardEvent): boolean {
    const mod = (e.ctrlKey || e.metaKey) && !e.altKey;
    if (mod && !e.shiftKey && e.key.toLowerCase() === "k") {
      if (matchMedia(NARROW).matches) this.openDrawer("list");
      else if (!this.layout.list) this.setLayout(toggleList(this.layout));
      // Once shown: the redraw comes first.
      requestAnimationFrame(() => {
        const field = [...document.querySelectorAll<HTMLInputElement>("input.notesearch")].find((input) => input.offsetParent !== null);
        field?.focus();
        field?.select();
      });
      return true;
    }
    if (this.search.trim() && (e.key === "F3" || (mod && e.key.toLowerCase() === "g"))) {
      this.step(e.shiftKey ? -1 : 1);
      return true;
    }
    return false;
  }

  /** It gets the tags filtered on: otherwise it wouldn't be in the list it was created from. A search would hide it too: cleared. */
  private newNote(engine: SyncEngine) {
    if (protectingTag(this.filter.tags, engine.allTagOptions())) return this.newProtectedNote(engine);
    if (this.filter.trash) this.setFilter(NO_FILTER);
    this.clearSearch();
    this.select(engine.create(this.filter.tags));
  }

  private setFilter(filter: TagFilter) {
    this.filter = filter;
    const username = Auth.getUsername();
    if (username) saveFilter(username, filter);
  }

  /**
   * Ticking a tag clears the tag search: the panel then shows where the tag is in the tree.
   * Narrow screens: ticking a tag none of whose subtags would narrow the list further (on some of
   * the notes shown, not all), or untagged, merged or trashed notes, closes the tags, after a moment
   * to see it done.
   */
  private pickInTags(engine: SyncEngine, filter: TagFilter) {
    const before = this.filter;
    this.setFilter(filter);
    // The tag ticked, after those above it that it ticked too (see toggle).
    const ticked = filter.tags.filter((tag) => !before.tags.includes(tag)).pop();
    if (ticked !== undefined) this.tagSearch = "";
    // Another pick in the meantime decides anew.
    clearTimeout(this.tagsClose);
    if (this.drawer !== "tags" || !matchMedia(NARROW).matches) return;
    const exclusive = (filter.untagged && !before.untagged) || (filter.merged && !before.merged) || (!!filter.trash && !before.trash);
    if (!exclusive && !(ticked !== undefined && !this.narrowsUnder(engine, ticked))) return;
    this.tagsClose = setTimeout(() => {
      if (this.drawer === "tags") this.closeDrawer();
    }, 300);
  }

  /** Whether a tag under {@code tag}, which is selected, is on some of the notes the list shows but not all. */
  private narrowsUnder(engine: SyncEngine, tag: string): boolean {
    const counts = this.tagCounts(engine);
    // A selected tag counts the notes shown.
    const shown = counts.find((count) => count.tag === tag)?.count ?? 0;
    return counts.some((count) => count.tag !== tag && isUnder(count.tag, tag) && !count.selected && count.count > 0 && count.count < shown);
  }

  /** Opened from a search, a note shows its first match. */
  /**
   * Opens it, then sets the route to it: a new entry in the history, unless {@code replace}. From a
   * drawer, in place of the drawer's entry: Back then goes to the note the drawer opened over. The
   * note that's open already, picked in the drawer, just closes it.
   */
  private select(id: string | undefined, replace = false) {
    if (this.drawer && id && id === this.selectedId) {
      this.closeDrawer();
      return;
    }
    replace ||= this.drawer !== undefined;
    this.open(id);
    Routing.goToNote(id, replace);
  }

  /** Not a new protected note being encrypted: empty in the engine until then. */
  private discardIfEmpty(id: string) {
    if (!vault.isWriting(id)) this.engine?.discardIfEmpty(id);
  }

  private open(id: string | undefined) {
    const username = Auth.getUsername();
    if (username) saveLastNote(username, id);
    if (this.selectedId && this.selectedId !== id) {
      reportPendingEdits();
      this.discardIfEmpty(this.selectedId);
    }
    if (id !== this.selectedId) {
      this.matchIndex = id && this.search.trim() ? 0 : -1;
      this.jump++;
      this.publishing = false;
      this.history = false;
    }
    this.selectedId = id;
    // A tag says its Markdown notes open rendered: each time they're opened.
    const note = id ? this.engine?.get(id) : undefined;
    if (note && this.engine && note.text.trim()) {
      const applied = this.applied(this.engine, note);
      if (applied.rendered && applied.markdown && !this.viewing.has(note.id)) this.setViewing(note.id, true);
    }
  }

  /** The fonts the tags use, downloaded to this device (see useTagFonts): when they change. */
  private keepTagFonts(tagOptions: { [tag: string]: { font?: string; monoFont?: string } }) {
    const ids = [...new Set(Object.values(tagOptions).flatMap((o) => [o.font, o.monoFont]).filter((id): id is string => !!id))].sort().join(",");
    if (ids === this.tagFonts) return;
    this.tagFonts = ids;
    void useTagFonts(ids ? ids.split(",") : []);
  }
}

const FORMATTING_KEY = "notes.formatting";

function loadFormatting(): boolean {
  try {
    return AccountStorage.getItem(FORMATTING_KEY) === "true";
  } catch {
    return false;
  }
}

/** A menu entry with a check mark: {@code onToggle} gets the new state. */
function menuItem(iconName: IconName, label: string, onclick: () => void, cls = ""): m.Children {
  return m("button.menuitem.iconitem" + cls, { type: "button", onclick, "aria-disabled": cls === ".unavailable" ? "true" : undefined },
    [icon(iconName), m("span.label", label)]);
}

/** Its check at the far right, the icons lined up with the other items'. */
function checkItem(iconName: IconName, label: string, on: boolean, onToggle: (on: boolean) => void): m.Children {
  return m("button.menuitem.iconitem.checkitem", { type: "button", role: "menuitemcheckbox", "aria-checked": String(on), onclick: () => onToggle(!on) }, [
    icon(iconName),
    m("span.label", label),
    m("span.checkmark", on ? icon("check") : null),
  ]);
}

/** The tags whose notes show only when they're selected (see TagFilter.visible). */
function hiddenTags(engine: SyncEngine): Set<string> {
  return new Set(Object.entries(engine.allTagOptions()).filter(([, options]) => options.hidden).map(([tag]) => tag));
}
