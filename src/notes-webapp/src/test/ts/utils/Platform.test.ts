import type { Platform as PlatformType } from "../../../ts/utils/Platform";

/** The module reads what the native app said once, when loaded: each case loads it afresh. */
function load(said: unknown): typeof PlatformType {
  // Node has neither: just what Platform uses of them.
  Object.assign(globalThis, { window: { NullbirdNative: said }, location: { origin: "https://page.example.com" } });
  let loaded: typeof PlatformType | undefined;
  jest.isolateModules(() => {
    loaded = jest.requireActual<{ Platform: typeof PlatformType }>("../../../ts/utils/Platform").Platform;
  });
  return loaded!;
}

describe("Platform", () => {
  test("in a browser: everything, and the page's own server", () => {
    const platform = load(undefined);
    expect(platform.isNative()).toBe(false);
    expect(platform.serverOrigin()).toBe("https://page.example.com");
    expect([platform.canExport(), platform.canImport(), platform.canUploadFonts(), platform.usesServiceWorker()]).toEqual([true, true, true, true]);
  });

  test("in a native app: its server, and no downloads, file pickers or service worker", () => {
    const platform = load({ platform: "ios", serverUrl: "https://notes.example.com" });
    expect(platform.isNative()).toBe(true);
    expect(platform.serverOrigin()).toBe("https://notes.example.com");
    expect(platform.overHttps()).toBe(true);
    expect([platform.canExport(), platform.canImport(), platform.canUploadFonts(), platform.usesServiceWorker()]).toEqual([false, false, false, false]);
  });

  test("the version shown: the app's, or just its name for an app that doesn't say it, or Web", () => {
    expect(load(undefined).appVersion()).toBe("Web");
    expect(load({ platform: "ios", serverUrl: "https://a.b", appVersion: "1.1.0" }).appVersion()).toBe("iOS 1.1.0");
    expect(load({ platform: "android", serverUrl: "https://a.b", appVersion: "1.0.0" }).appVersion()).toBe("Android 1.0.0");
    expect(load({ platform: "macos", serverUrl: "https://a.b", appVersion: "1.4.0" }).appVersion()).toBe("macOS 1.4.0");
    expect(load({ platform: "android", serverUrl: "https://a.b" }).appVersion()).toBe("Android");
    for (const appVersion of [3, "", "1.0 <b>", "x".repeat(41)]) {
      const platform = load({ platform: "ios", serverUrl: "https://a.b", appVersion });
      expect([platform.isNative(), platform.appVersion()]).toEqual([true, "iOS"]);
    }
  });

  test("servers: only in an app that can be asked", async () => {
    expect(load(undefined).canSwitchServers()).toBe(false);
    expect(load({ platform: "ios", serverUrl: "https://a.b" }).canSwitchServers()).toBe(false);
    expect(load({ platform: "ios", serverUrl: "https://a.b", call: "servers" }).canSwitchServers()).toBe(false);
    await expect(load(undefined).nativeCall("servers")).rejects.toThrow();

    const call = jest.fn((name: string) => (name === "servers" ? Promise.resolve([]) : Promise.reject(new Error("Unknown call."))));
    const platform = load({ platform: "ios", serverUrl: "https://a.b", call });
    expect(platform.canSwitchServers()).toBe(true);
    await expect(platform.nativeCall("servers")).resolves.toEqual([]);
    await expect(platform.nativeCall("switchServer", { url: "https://c.d" })).rejects.toThrow("Unknown call.");
    expect(call).toHaveBeenLastCalledWith("switchServer", { url: "https://c.d" });
    const throwing = load({ platform: "ios", serverUrl: "https://a.b", call: () => { throw new Error("Gone."); } });
    await expect(throwing.nativeCall("servers")).rejects.toThrow("Gone.");
  });

  test("anything invalid is taken for a browser", () => {
    for (const said of ["ios", { platform: "windows", serverUrl: "https://a.b" }, { platform: "android", serverUrl: "http://a.b" },
      { platform: "android", serverUrl: "https://a.b/" }, { platform: "android" }]) {
      expect(load(said).isNative()).toBe(false);
    }
  });
});
