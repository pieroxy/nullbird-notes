import { biometryName, parseBiometry, parseLoadedKey } from "../../../ts/utils/NativeVaultKey";
import { toBase64 } from "../../../ts/utils/VaultCrypto";

describe("NativeVaultKey", () => {
  test("the biometrics the app says, anything else being none", () => {
    expect(parseBiometry("faceid")).toBe("faceid");
    expect(parseBiometry("biometrics")).toBe("biometrics");
    expect(parseBiometry(null)).toBeNull();
    expect(parseBiometry("retina")).toBeNull();
    expect(biometryName("touchid")).toBe("Touch ID");
  });

  test("a key of 32 bytes, or why not; anything else is refused", () => {
    const key = new Uint8Array(32).fill(7);
    expect(parseLoadedKey({ key: toBase64(key) })).toEqual({ key });
    expect(parseLoadedKey({ error: "cancelled" })).toEqual({ error: "cancelled" });
    expect(parseLoadedKey({ error: "gone" })).toEqual({ error: "gone" });
    expect(() => parseLoadedKey({ key: toBase64(new Uint8Array(16)) })).toThrow();
    expect(() => parseLoadedKey({ key: "not base64!" })).toThrow();
    expect(() => parseLoadedKey({ error: "other" })).toThrow();
    expect(() => parseLoadedKey(null)).toThrow();
  });
});
