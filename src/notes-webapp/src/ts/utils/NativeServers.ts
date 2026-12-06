import m from "mithril";
import { Platform } from "./Platform";

/** A server in the native app (see BridgeCall in the iOS app): its address, and its accounts as its web app last said. */
export interface NativeServer {
  /** https://host[:port]. */
  url: string;
  /** As shown: the address without https://. */
  name: string;
  accounts: string[];
  /** The one this page is from. */
  current: boolean;
}

/** Undefined until the app has answered. */
let servers: NativeServer[] | undefined;
let loading: Promise<void> | undefined;
/** What this page last told the app: told again only when it changes. */
let reported: string | undefined;

/** The app's answer, checked: anything that isn't a server is left out. */
export function parseServers(answer: unknown): NativeServer[] {
  if (!Array.isArray(answer)) return [];
  return answer.flatMap((item: unknown) => {
    if (!item || typeof item !== "object") return [];
    const { url, accounts, current } = item as Record<string, unknown>;
    if (typeof url !== "string" || !/^https:\/\/[^/?#]+$/.test(url)) return [];
    const names = Array.isArray(accounts) ? accounts.filter((a): a is string => typeof a === "string") : [];
    return [{ url, name: url.slice("https://".length), accounts: names, current: current === true }];
  });
}

/**
 * The servers of the native app, where it has several (see Platform.canSwitchServers): each keeps its
 * own notes on the device, the app shows one at a time. Adding, switching and removing are the app's:
 * it asks the address and checks it, it confirms a removal.
 */
export const NativeServers = {
  available(): boolean {
    return Platform.canSwitchServers();
  },

  /** As the app last said: undefined while it's asked (the first call asks it). */
  list(): NativeServer[] | undefined {
    if (servers === undefined) void NativeServers.refresh();
    return servers;
  },

  refresh(): Promise<void> {
    if (!NativeServers.available()) return Promise.resolve();
    loading ??= Platform.nativeCall("servers")
      .then((answer) => {
        servers = parseServers(answer);
      })
      .catch(() => {
        servers = [];
      })
      .finally(() => {
        loading = undefined;
        m.redraw();
      });
    return loading;
  },

  /** The app's screen to add a server: the list is asked again if it added one. */
  async add(): Promise<void> {
    if ((await Platform.nativeCall("addServer").catch(() => false)) === true) await NativeServers.refresh();
  },

  /** The app shows that server in place of this page. */
  switchTo(url: string): void {
    void Platform.nativeCall("switchServer", { url }).catch(() => undefined);
  },

  /** The app asks first. Removing this page's server: the app shows another one. */
  async remove(url: string): Promise<void> {
    if ((await Platform.nativeCall("removeServer", { url }).catch(() => false)) === true) await NativeServers.refresh();
  },

  /** Tells the app who's logged in on this server, for its list (here, and in its own settings). */
  reportAccounts(usernames: string[]): void {
    if (!NativeServers.available()) return;
    const said = JSON.stringify(usernames);
    if (said === reported) return;
    reported = said;
    void Platform.nativeCall("reportAccounts", { accounts: usernames }).catch(() => undefined);
    const own = servers?.find((server) => server.current);
    if (own) own.accounts = usernames;
  },
};
