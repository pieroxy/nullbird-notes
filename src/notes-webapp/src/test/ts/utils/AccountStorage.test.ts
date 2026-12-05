import type { AccountStorage as AccountStorageType } from "../../../ts/utils/AccountStorage";
import type { TabAccount as TabAccountType } from "../../../ts/utils/TabAccount";

/** Node has neither: just what the modules use of them. */
const local = new Map<string, string>();
const tab = new Map<string, string>();
const storage = (map: Map<string, string>) => ({
  getItem: (key: string) => map.get(key) ?? null,
  setItem: (key: string, value: string) => map.set(key, value),
  removeItem: (key: string) => map.delete(key),
});

/** The modules read the tab's account once: each case loads them afresh, as a page load does. */
function load(): { AccountStorage: typeof AccountStorageType; TabAccount: typeof TabAccountType } {
  Object.assign(globalThis, { localStorage: storage(local), sessionStorage: storage(tab) });
  let loaded: ReturnType<typeof load> | undefined;
  jest.isolateModules(() => {
    loaded = {
      AccountStorage: jest.requireActual("../../../ts/utils/AccountStorage").AccountStorage,
      TabAccount: jest.requireActual("../../../ts/utils/TabAccount").TabAccount,
    };
  });
  return loaded!;
}

beforeEach(() => {
  local.clear();
  tab.clear();
});

describe("TabAccount", () => {
  test("the tab's own, else the device's last, else none", () => {
    expect(load().TabAccount.get()).toBeNull();
    local.set("notes.lastUser", "alice");
    expect(load().TabAccount.get()).toBe("alice");
    tab.set("notes.account", "bob");
    expect(load().TabAccount.get()).toBe("bob");
  });

  test("set: the tab's and the device's last; null forgets both", () => {
    const { TabAccount } = load();
    TabAccount.set("bob");
    expect([tab.get("notes.account"), local.get("notes.lastUser"), TabAccount.get()]).toEqual(["bob", "bob", "bob"]);
    TabAccount.set(null);
    expect([tab.size, local.size, TabAccount.get()]).toEqual([0, 0, null]);
  });

  test("storage unavailable: no account", () => {
    Object.assign(globalThis, { sessionStorage: undefined });
    let get: (() => string | null) | undefined;
    jest.isolateModules(() => (get = jest.requireActual("../../../ts/utils/TabAccount").TabAccount.get));
    expect(get!()).toBeNull();
  });
});

describe("AccountStorage", () => {
  test("each account its own values", () => {
    tab.set("notes.account", "alice");
    load().AccountStorage.setItem("notes.textsize", "large");
    tab.set("notes.account", "bob");
    const { AccountStorage } = load();
    expect(AccountStorage.getItem("notes.textsize")).toBeNull();
    AccountStorage.setItem("notes.textsize", "small");
    expect(Object.fromEntries(local)).toEqual(expect.objectContaining({ "alice:notes.textsize": "large", "bob:notes.textsize": "small" }));
    AccountStorage.removeItem("notes.textsize");
    expect(local.has("bob:notes.textsize")).toBe(false);
    expect(AccountStorage.key("notes.textsize")).toBe("bob:notes.textsize");
  });

  test("a value from before accounts moves to the first account that reads it", () => {
    local.set("notes.textsize", "large");
    tab.set("notes.account", "alice");
    expect(load().AccountStorage.getItem("notes.textsize")).toBe("large");
    expect(local.get("alice:notes.textsize")).toBe("large");
    expect(local.has("notes.textsize")).toBe(false);
    tab.set("notes.account", "bob");
    expect(load().AccountStorage.getItem("notes.textsize")).toBeNull();
  });

  test("the account's own value wins over one from before accounts", () => {
    local.set("notes.textsize", "large");
    local.set("alice:notes.textsize", "small");
    tab.set("notes.account", "alice");
    expect(load().AccountStorage.getItem("notes.textsize")).toBe("small");
    expect(local.get("notes.textsize")).toBe("large");
  });

  test("no account: the keys as they are", () => {
    const { AccountStorage } = load();
    AccountStorage.setItem("notes.spacing", "compact");
    expect(local.get("notes.spacing")).toBe("compact");
    expect(AccountStorage.getItem("notes.spacing")).toBe("compact");
  });
});
