import m from "mithril";
import { ask, notify } from "../Toasts";
import { ApiEndpoints } from "../../auto/ApiEndpoints";
import { NoteDefaults } from "../../auto/api-types";
import { session } from "../../sync/Session";
import { Auth } from "../../utils/Auth";
import { Endpoints } from "../../utils/navigation/Endpoints";
import { Routing } from "../../utils/navigation/Routing";
import { VersionInfo } from "../../utils/VersionInfo";
import { NO_FILTER, saveFilter } from "../../utils/TagFilter";
import { Platform } from "../../utils/Platform";
import { NativeServers } from "../../utils/NativeServers";
import { EMOJI_HELPER, loadChoice, saveChoice, Setting, SPACING, TEXT_PIXELS, TEXT_SIZE } from "../../utils/Appearance";
import { ChangePasswordForm } from "../ChangePasswordForm";
import { FontChoices } from "../FontChoices";
import { ImportNotes } from "../ImportNotes";
import { MailToNoteSection } from "../MailToNoteSection";
import { SecondFactorSection } from "../SecondFactorSection";
import { PageSection, sectionedPage } from "../SectionedPage";
import { AbstractPage } from "./AbstractPage";
import { VaultSection } from "../VaultSection";
import { vault } from "../../sync/Vault";

export interface AccountPageAttrs {
  /** From the route: /account/:section. Absent at /account. */
  section?: string;
}

/**
 * Settings: who's logged in and logging out, then the sections, each at
 * /account/:section (see sectionedPage). Opens the user's notes (see NotesSession) if they aren't
 * yet: the sync goes on, and logging out knows what isn't synced.
 */
export class AccountPage extends AbstractPage<AccountPageAttrs> {
  private loggingOut = false;
  private addingGuide = false;
  private readonly sections: PageSection[] = [
    { id: "appearance", title: "Appearance", render: () => this.appearance() },
    { id: "notes", title: "Notes", render: () => this.notes() },
    // Export and import only: where neither is possible (see Platform), it has nothing to show.
    ...(Platform.canExport() || Platform.canImport() ? [{ id: "data", title: "Your notes", render: () => this.data() }] : []),
    { id: "mailtonote", title: "Mail to note", render: () => m(MailToNoteSection) },
    { id: "vault", title: "Protected notes", render: () => m(VaultSection) },
    { id: "security", title: "Security", render: () => this.security() },
    { id: "accounts", title: "Accounts", render: () => this.accounts() },
    ...(NativeServers.available() ? [{ id: "servers", title: "Servers", render: () => this.servers() }] : []),
  ];

  oninit() {
    const username = Auth.getUsername();
    if (username) void session.open(username);
    VersionInfo.load();
  }

  getPageTitle(): string {
    return "Settings - Notes";
  }

  render({ attrs }: m.Vnode<AccountPageAttrs>): m.Children {
    return sectionedPage({
      route: Endpoints.ACCOUNT,
      title: "Settings",
      sections: this.sections,
      section: attrs.section,
      className: "accountpage",
      navHeader: [
        m("p", ["Logged in as ", m("strong", Auth.getUsername())]),
        m("p.muted", "Logging out removes your notes from this device. They stay on the server."),
        m("button.secondary", { type: "button", disabled: this.loggingOut, onclick: () => void this.logout() }, "Log out"),
      ],
      otherPage: Auth.isAdmin() ? { route: Endpoints.ADMIN, title: "Administration", icon: "monitor-cog" } : undefined,
      navFooter: VersionInfo.text() ? m("p.accountversion", VersionInfo.text()) : null,
    });
  }

  private appearance(): m.Children {
    return [
      m("h2", "Text size"),
      // Each sample at its own size, whatever the one chosen; enlarged alike, to be told apart.
      choices(TEXT_SIZE, "textsize", "Text size", (id) => m("span.sample", { style: { fontSize: TEXT_PIXELS[id] * 1.5 + "px" } }, "Aa")),
      m("h2", "Spacing"),
      m("p.muted", "How close together the notes, tags and menu items are."),
      // Three rows, as far apart as rows are at that spacing.
      choices(SPACING, "spacing", "Spacing", (id) => m("span.sample.rows." + id, [m("i"), m("i"), m("i")])),
      m(FontChoices),
      m("h2", "Emoji button"),
      m("p.muted", "A button by the note's, to insert emojis. Phones and tablets have them on their keyboard already."),
      choices(EMOJI_HELPER, "emojihelper", "Emoji button", (id) => m("span.sample.words", EMOJI_SAMPLES[id])),
      m("p.muted.devicenote", "All of these are for this device only: each of yours keeps its own."),
    ];
  }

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

  private security(): m.Children {
    return [
      m("h2", "Password"),
      m(ChangePasswordForm, { username: Auth.getUsername() ?? "" }),
      m(SecondFactorSection, { username: Auth.getUsername() ?? "" }),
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

  /**
   * The accounts logged in on this browser: each tab uses one, switching reloads it for another.
   * Logging in adds one; logging out (above) removes the tab's.
   */
  private accounts(): m.Children {
    const current = Auth.getUsername() ?? "";
    const others = Auth.getAccounts().filter((account) => account.username !== current);
    return [
      m("h2", "Accounts"),
      m("p.muted", "The accounts logged in on this browser. Each tab shows one of them, with its own notes and settings."),
      m("ul.accountlist", [
        m("li", { key: current }, [m("strong", current), m("span.muted", Auth.isOffline() ? "This tab, offline" : "This tab")]),
        ...others.map((account) => m("li", { key: account.username }, [
          m("strong", account.username),
          m("button.secondary", { type: "button", onclick: () => Auth.switchTo(account.username) }, "Switch"),
        ])),
      ]),
      Auth.isOffline() ? m("p.muted", "Offline: the other accounts of this browser show once the server is back.") : null,
      m("button", { type: "button", disabled: Auth.isOffline(), onclick: () => Routing.goToScreen(Endpoints.LOGIN) }, "Add an account"),
    ];
  }

  /**
   * The native app's servers (see NativeServers): each with its own accounts and its own notes on
   * the device. Adding and removing are the app's own screens; switching shows the other server's
   * web app in place of this one.
   */
  private servers(): m.Children {
    const servers = NativeServers.list();
    const accounts = (names: string[]) => (names.length ? names.join(", ") : "Not logged in");
    return [
      m("h2", "Servers"),
      m("p.muted", "The servers in this app. Each one keeps its own accounts and its own notes on this device."),
      servers === undefined ? m("p.muted", "…") : m("ul.accountlist.serverlist", servers.map((server) => m("li", { key: server.url }, [
        m(".servername", [m("strong", server.name), m("span.muted", server.current ? "This server · " + accounts(server.accounts) : accounts(server.accounts))]),
        m(".serveractions", [
          server.current ? null : m("button.secondary", { type: "button", onclick: () => NativeServers.switchTo(server.url) }, "Switch"),
          m("button.secondary", { type: "button", onclick: () => void NativeServers.remove(server.url) }, "Remove"),
        ]),
      ]))),
      m("button", { type: "button", onclick: () => void NativeServers.add() }, "Add a server"),
    ];
  }

  /**
   * Logging out wipes this device's copy of the notes: a shared computer mustn't keep them. The
   * browser's other accounts stay logged in: the tab goes on with the next one.
   */
  private async logout() {
    const pending = session.engine?.status().pending ?? 0;
    if (pending > 0 && !await ask(pending + (pending > 1 ? " notes have" : " note has")
      + " changes not synced yet, which will be lost. Log out anyway?", { action: "Log out", danger: true })) return;
    this.loggingOut = true;
    const username = Auth.getUsername();
    if (username) {
      // Logging in again doesn't bring the biometrics back.
      await vault.disableBiometrics();
      await session.destroy(username);
      saveFilter(username, NO_FILTER);
    }
    const left = await Auth.logout();
    if (left.length) Auth.switchTo(left[0].username);
    else Routing.goToScreen(Endpoints.LOGIN);
  }
}

const EMOJI_SAMPLES: Record<string, string> = { auto: "On computers", shown: "Everywhere", hidden: "Nowhere" };

/** Radio buttons drawn as tiles, each with a sample of what it does. */
function choices(setting: Setting, name: string, label: string, sample: (id: string) => m.Children): m.Children {
  const chosen = loadChoice(setting);
  return m(".choices", { role: "radiogroup", "aria-label": label }, setting.choices.map((c) =>
    m("label.choice", { key: c.id, class: c.id === chosen ? "chosen" : "" }, [
      m("input", { type: "radio", name, value: c.id, checked: c.id === chosen, onchange: () => saveChoice(setting, c.id) }),
      sample(c.id),
      m("span", c.label),
    ])));
}
