import m from "mithril";
import { ApiEndpoints } from "../auto/ApiEndpoints";
import { SessionAccount } from "../auto/api-types";
import { Api, ApiError, ApiErrorKind } from "./api/Api";
import { Endpoints } from "./navigation/Endpoints";
import { NativeServers } from "./NativeServers";
import { TabAccount } from "./TabAccount";

export enum AuthStatus {
  LOGGED_IN,
  NO_SESSION,
  CHECKING,
  /** SessionApi couldn't be reached, and no user's notes can be opened without it; retried every RETRY_DELAY_MS. */
  UNREACHABLE,
  /** The server runs another build (see Api.outdated): nothing more is asked of it. */
  OUTDATED,
}

const RETRY_DELAY_MS = 5000;
/** In sessionStorage: this tab already reloaded for a new build, so a second 409 shows the banner instead of looping. */
const RELOADED_KEY = "notes.reloadedForBuild";
/** Past it, the server counts as unreachable: a server that doesn't answer mustn't keep the notes away. */
const CHECK_TIMEOUT_MS = 5000;
/**
 * Client-side session state. The session itself is an HttpOnly cookie this code can't see, which
 * may hold several accounts: on page load, SessionApi tells which. The tab uses one of them (see
 * TabAccount), logged in if the session still has it.
 * <p>
 * If the server can't be reached, the tab's account is taken as logged in, unverified (see
 * {@link Auth.isOffline}): their notes are on the device anyway, and the sync catches up once the
 * server is back. SessionApi is asked again every RETRY_DELAY_MS until it answers; if it then says
 * the account isn't logged in, the user is sent to the login page as usual, their unsynced edits
 * kept on the device. Only logging out forgets the account.
 */
export class Auth {
  /** Undefined until SessionApi has answered; null when not logged in. */
  private static username: string | null | undefined;
  /** As the server said at login or at the last session check. */
  private static admin = false;
  /** Logged in as the last user without the server's word for it. */
  private static offline = false;
  private static checkInProgress = false;
  private static unreachable = false;
  /** The accounts logged in on the browser's session, as SessionApi last said: none until it has. */
  private static accounts: SessionAccount[] = [];

  static getStatus(): AuthStatus {
    if (typeof Auth.username === "string") return AuthStatus.LOGGED_IN;
    if (Auth.username === null) return AuthStatus.NO_SESSION;
    if (Api.outdated) return AuthStatus.OUTDATED;
    if (!Auth.checkInProgress && !Auth.unreachable) Auth.check();
    return Auth.unreachable ? AuthStatus.UNREACHABLE : AuthStatus.CHECKING;
  }

  /** Null unless logged in. */
  static getUsername(): string | null {
    return Auth.username ?? null;
  }

  /**
   * Whether to show the Administration pages. Only the UI: the server checks for itself whatever
   * they ask of it. Never while offline: the server's word is needed.
   */
  static isAdmin(): boolean {
    return typeof Auth.username === "string" && Auth.admin && !Auth.offline;
  }

  /** Whether the user was let in without the server, which couldn't be reached. */
  static isOffline(): boolean {
    return typeof Auth.username === "string" && Auth.offline;
  }

  /** The accounts logged in on this browser, the tab's included, in the order they were logged in. Empty until the server said. */
  static getAccounts(): SessionAccount[] {
    return Auth.accounts;
  }

  /** Tells the native app, if it can be told, for its list of servers (see NativeServers). */
  private static setAccounts(accounts: SessionAccount[]) {
    Auth.accounts = accounts;
    NativeServers.reportAccounts(accounts.map((account) => account.username));
  }

  /** The tab's account, logged in as the server said. */
  private static setLoggedIn(username: string, admin: boolean) {
    Auth.username = username;
    Auth.admin = admin;
    Auth.offline = false;
    TabAccount.set(username);
  }

  /**
   * Once {@code username} logged in from the login page. The tab's account already: carries on.
   * Another: the page reloads for it (see switchTo).
   */
  static loggedIn(username: string, admin: boolean) {
    if (!Auth.accounts.some((account) => account.username === username)) Auth.setAccounts([...Auth.accounts, { username, admin }]);
    if (username === TabAccount.get() && Auth.username !== undefined) {
      Auth.setLoggedIn(username, admin);
      return;
    }
    Auth.switchTo(username);
  }

  /**
   * Makes {@code username} the tab's account, and reloads the page on the notes: everything opens
   * anew for them, their notes, their settings. A reload works in the native apps as in a browser.
   */
  static switchTo(username: string) {
    TabAccount.set(username);
    location.hash = "#!" + Endpoints.HOME;
    location.reload();
  }

  /** The server says there's no session: back to the login page. The device keeps the user's notes, and offline start. */
  static clearSession() {
    Auth.username = null;
    Auth.admin = false;
    Auth.offline = false;
  }

  /**
   * Logs the tab's account out, client-side even if the server can't be reached; the browser's other
   * accounts stay logged in.
   *
   * @return the accounts left on this browser, to switch to.
   */
  static async logout(): Promise<SessionAccount[]> {
    const username = Auth.username;
    try {
      await ApiEndpoints.Logout.call({});
    } catch {
      // The server-side login then lives on until it expires.
    }
    TabAccount.set(null);
    Auth.clearSession();
    Auth.setAccounts(Auth.accounts.filter((account) => account.username !== username));
    return Auth.accounts;
  }

  /**
   * The server runs another build, and nothing was shown yet: reloads at once, rather than offering
   * to. The reload gets the server's build from the native app or the service worker; if they can't
   * (offline, a download failed), the old page comes back and shows the banner.
   */
  private static reloadOnce() {
    try {
      if (sessionStorage.getItem(RELOADED_KEY) !== null) return;
      sessionStorage.setItem(RELOADED_KEY, "1");
    } catch {
      // Not remembered across the reload: it could loop.
      return;
    }
    location.reload();
  }

  /** The server took this build: a later upgrade may reload again. */
  private static forgetReload() {
    try {
      sessionStorage.removeItem(RELOADED_KEY);
    } catch {
      // Nothing was stored.
    }
  }

  private static check() {
    Auth.checkInProgress = true;
    const timeout = new AbortController();
    const timer = setTimeout(() => timeout.abort(), CHECK_TIMEOUT_MS);
    ApiEndpoints.Session.call({}, { signal: timeout.signal })
      .then((output) => {
        Auth.forgetReload();
        Auth.unreachable = false;
        Auth.setAccounts(output.accounts);
        const tab = TabAccount.get();
        const own = output.accounts.find((account) => account.username === tab);
        if (own) {
          Auth.setLoggedIn(own.username, own.admin);
        } else if (tab === null && output.accounts.length) {
          // A tab with no account yet, on a browser with some: the first one's. Without storage, a
          // reload wouldn't know it: this page goes on with it.
          const first = output.accounts[0];
          if (TabAccount.set(first.username)) Auth.switchTo(first.username);
          else Auth.setLoggedIn(first.username, first.admin);
        } else {
          Auth.clearSession();
        }
      })
      .catch((err: unknown) => {
        if (Api.outdated) {
          if (Auth.username === undefined) Auth.reloadOnce();
          return;
        }
        const lastUser = TabAccount.get();
        const cantReach = err instanceof ApiError && (err.kind === ApiErrorKind.UNREACHABLE || err.kind === ApiErrorKind.BAD_RESPONSE);
        if (cantReach && lastUser && Auth.username === undefined) {
          Auth.username = lastUser;
          Auth.admin = false;
          Auth.offline = true;
        }
        if (Auth.offline) {
          setTimeout(() => Auth.check(), RETRY_DELAY_MS);
          return;
        }
        Auth.unreachable = true;
        setTimeout(() => {
          Auth.unreachable = false;
          m.redraw();
        }, RETRY_DELAY_MS);
      })
      .finally(() => {
        clearTimeout(timer);
        Auth.checkInProgress = false;
      });
  }
}
