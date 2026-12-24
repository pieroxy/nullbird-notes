import {
  createVault, decryptNote, encryptNote, isEncrypted, keyCheck, keyFromRaw, parseRecoveryKey, rawKey, unlock, unlockWithRecoveryKey,
  withNewPassword, WrongSecretError,
} from "../../../ts/utils/VaultCrypto";

/** Fast: the tests aren't about the derivation's cost. */
const ITERATIONS = 1000;

describe("VaultCrypto", () => {
  test("a note round-trips, its title in clear, whatever its line breaks", async () => {
    const { key } = await createVault("secret", ITERATIONS);
    for (const plain of ["Card", "Card\n", "Card\nline 1\n\nline 2 é 😀\n", "", "\nno title"]) {
      const text = await encryptNote(key, plain);
      expect(isEncrypted(text)).toBe(true);
      expect(text.split("\n")[0]).toBe(plain.split("\n")[0]);
      expect(text).not.toContain("line 1");
      expect(await decryptNote(key, text)).toBe(plain);
    }
  });

  test("each encryption differs, and a long body is compressed", async () => {
    const { key } = await createVault("secret", ITERATIONS);
    const plain = "Card\n" + "0123456789".repeat(1000);
    const a = await encryptNote(key, plain);
    expect(a).not.toBe(await encryptNote(key, plain));
    expect(a.length).toBeLessThan(plain.length / 10);
  });

  test("a renamed note decrypts with its new title; another key fails", async () => {
    const { key } = await createVault("secret", ITERATIONS);
    const other = await createVault("secret", ITERATIONS);
    const text = await encryptNote(key, "Card\n1234");
    expect(await decryptNote(key, "Card (Conflicted)" + text.slice(4))).toBe("Card (Conflicted)\n1234");
    await expect(decryptNote(other.key, text)).rejects.toThrow();
  });

  test("a note encrypted with its title as additional data still decrypts, under that title only", async () => {
    const vault = await createVault("secret", ITERATIONS);
    const raw = await rawKey(vault.keys, "secret");
    const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt"]);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const body = new Uint8Array(await new Response(new Blob([new TextEncoder().encode("\n1234")]).stream()
      .pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer());
    const encrypted = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: new TextEncoder().encode("Card") }, key,
      body));
    const text = "Card\nnbenc1:" + btoa(String.fromCharCode(...iv, ...encrypted));
    expect(await decryptNote(vault.key, text)).toBe("Card\n1234");
    await expect(decryptNote(vault.key, "Renamed" + text.slice(4))).rejects.toThrow();
  });

  test("the password and the recovery key unlock the same key; wrong ones don't", async () => {
    const vault = await createVault("secret", ITERATIONS);
    const text = await encryptNote(vault.key, "Card\n1234");
    expect(await decryptNote(await unlock(vault.keys, "secret"), text)).toBe("Card\n1234");
    expect(await decryptNote(await unlockWithRecoveryKey(vault.keys, vault.recoveryKey.toLowerCase().replace(/-/g, " ")), text))
      .toBe("Card\n1234");
    await expect(unlock(vault.keys, "wrong")).rejects.toBeInstanceOf(WrongSecretError);
    await expect(unlockWithRecoveryKey(vault.keys, "AAAA")).rejects.toBeInstanceOf(WrongSecretError);
  });

  test("a new password, from the old one or the recovery key, keeps the notes readable", async () => {
    const vault = await createVault("secret", ITERATIONS);
    const text = await encryptNote(vault.key, "Card\n1234");
    const changed = await withNewPassword(vault.keys, { password: "secret" }, "new", ITERATIONS);
    expect(changed.recoveryWrappedKey).toBe(vault.keys.recoveryWrappedKey);
    expect(await decryptNote(await unlock(changed, "new"), text)).toBe("Card\n1234");
    await expect(unlock(changed, "secret")).rejects.toBeInstanceOf(WrongSecretError);
    const recovered = await withNewPassword(changed, { recoveryKey: vault.recoveryKey }, "newer", ITERATIONS);
    expect(await decryptNote(await unlock(recovered, "newer"), text)).toBe("Card\n1234");
  });

  test("recovery keys are 52 base32 characters in groups of 4", async () => {
    const { recoveryKey } = await createVault("secret", ITERATIONS);
    expect(recoveryKey).toMatch(/^([A-Z2-7]{4}-){12}[A-Z2-7]{4}$/);
    expect(parseRecoveryKey(recoveryKey)).toHaveLength(32);
    expect(parseRecoveryKey(recoveryKey.slice(1))).toBeNull();
    expect(parseRecoveryKey("1" + recoveryKey.slice(1))).toBeNull();
  });

  test("the format is the server's", () => {
    expect(isEncrypted("Card\nnbenc1:AbC+/9==")).toBe(true);
    expect(isEncrypted("Card\nnbenc1:AbC\n")).toBe(false);
    expect(isEncrypted("Card\n\nnbenc1:AbC")).toBe(false);
  });

  test("the raw key, as the app keeps it, unlocks the same notes; its check tells it apart", async () => {
    const vault = await createVault("secret", ITERATIONS);
    const other = await createVault("secret", ITERATIONS);
    const text = await encryptNote(vault.key, "Card\n1234");
    const raw = await rawKey(vault.keys, "secret");
    expect(raw.length).toBe(32);
    expect(await decryptNote(await keyFromRaw(raw), text)).toBe("Card\n1234");
    expect(await keyCheck(raw)).toBe(await keyCheck(await rawKey(vault.keys, "secret")));
    expect(await keyCheck(raw)).not.toBe(await keyCheck(await rawKey(other.keys, "secret")));
    await expect(rawKey(vault.keys, "wrong")).rejects.toBeInstanceOf(WrongSecretError);
  });
});
