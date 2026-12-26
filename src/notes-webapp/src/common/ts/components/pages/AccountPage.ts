import m from "mithril";
import { Auth } from "../../utils/Auth";
import { HostApp } from "../../utils/HostApp";
import { Endpoints } from "../../utils/navigation/Endpoints";
import { Routing } from "../../utils/navigation/Routing";
import { VersionInfo } from "../../utils/VersionInfo";
import { NativeServers } from "../../utils/NativeServers";
import { EMOJI_HELPER, loadChoice, saveChoice, Setting, SPACING, TEXT_PIXELS, TEXT_SIZE } from "../../utils/Appearance";
import { ChangePasswordForm } from "../ChangePasswordForm";
import { FontChoices } from "../FontChoices";
import { SecondFactorSection } from "../SecondFactorSection";
import { PageSection, sectionedPage } from "../SectionedPage";
import { AbstractPage } from "./AbstractPage";

export interface AccountPageAttrs {
  app: HostApp;
  /** From the route: /account/:section. Absent at /account. */
  section?: string;
}

/**
 * Settings: who's logged in and logging out, then the sections, each at
 * /account/:section (see sectionedPage), the app's own among them (see HostApp). Opens the user's
 * data if it isn't yet: the sync goes on, and logging out knows what isn't synced.
 */
export class AccountPage extends AbstractPage<AccountPageAttrs> {
  private loggingOut = false;
  private readonly app: HostApp;
  private readonly sections: PageSection[];

  constructor({ attrs: { app } }: m.Vnode<AccountPageAttrs>) {
    super();
    this.app = app;
    this.sections = [
      { id: "appearance", title: "Appearance", render: () => this.appearance() },
      ...app.settingsSections(),
      { id: "security", title: "Security", render: () => this.security() },
      { id: "accounts", title: "Accounts", render: () => this.accounts() },
      ...(NativeServers.available() ? [{ id: "servers", title: "Servers", render: () => this.servers() }] : []),
    ];
  }

  oninit() {
    const username = Auth.getUsername();
    if (username) this.app.open(username);
    VersionInfo.load();
  }

  getPageTitle(): string {
    return "Settings - " + this.app.name;
  }

  render({ attrs }: m.Vnode<AccountPageAttrs>): m.Children {
    return sectionedPage({
      app: this.app,
      route: Endpoints.ACCOUNT,
      title: "Settings",
      sections: this.sections,
      section: attrs.section,
      className: "accountpage",
      navHeader: [
        m("p", ["Logged in as ", m("strong", Auth.getUsername())]),
        m("p.muted", "Logging out removes your " + this.app.items + " from this device. They stay on the server."),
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
      m("p.muted", "How close together the " + this.app.items + ", tags and menu items are."),
      // Three rows, as far apart as rows are at that spacing.
      choices(SPACING, "spacing", "Spacing", (id) => m("span.sample.rows." + id, [m("i"), m("i"), m("i")])),
      m(FontChoices, { app: this.app }),
      this.app.emojiButton ? [
        m("h2", "Emoji button"),
        m("p.muted", "A button by the " + this.app.item + "'s, to insert emojis. Phones and tablets have them on their keyboard already."),
        choices(EMOJI_HELPER, "emojihelper", "Emoji button", (id) => m("span.sample.words", EMOJI_SAMPLES[id])),
      ] : null,
      m("p.muted.devicenote", "All of these are for this device only: each of yours keeps its own."),
    ];
  }

  private security(): m.Children {
    return [
      m("h2", "Password"),
      m(ChangePasswordForm, { username: Auth.getUsername() ?? "" }),
      m(SecondFactorSection, { username: Auth.getUsername() ?? "" }),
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
      m("p.muted", "The accounts logged in on this browser. Each tab shows one of them, with its own " + this.app.items + " and settings."),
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
      m("p.muted", "The servers in this app. Each one keeps its own accounts and its own " + this.app.items + " on this device."),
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
   * Logging out wipes this device's copy of the user's data: a shared computer mustn't keep it. The
   * browser's other accounts stay logged in: the tab goes on with the next one.
   */
  private async logout() {
    if (!await this.app.confirmLogout()) return;
    this.loggingOut = true;
    const username = Auth.getUsername();
    if (username) await this.app.forget(username);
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
