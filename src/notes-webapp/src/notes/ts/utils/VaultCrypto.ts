import { VaultKeys } from "../../../common/ts/auto/api-types";

/**
 * The cryptography of password protected notes, with WebCrypto only.
 * <p>
 * A random data key (AES-GCM, 256 bits) encrypts the notes. The server keeps it wrapped twice (see
 * VaultKeys): by a key derived from the vault password (PBKDF2-SHA256), and by the recovery key, 256
 * random bits the user writes down. Changing the password wraps the same data key again: no note
 * changes.
 * <p>
 * A note's text is its title in clear, then {@link PREFIX} and, in base64, a random IV and its body
 * (everything after the title, its line break included), compressed then encrypted. The title isn't
 * bound to the body: the server renames a conflict's copy. As the server's EncryptedText.
 */
export const PREFIX = "nbenc1:";
const KDF = "PBKDF2-SHA256";
/** OWASP's recommendation for PBKDF2-SHA256 (2023): a fraction of a second on a phone. */
export const ITERATIONS = 600_000;
const ENCRYPTED = /^([^\n]*)\nnbenc1:([A-Za-z0-9+/]+={0,2})$/;
const IV_BYTES = 12;
const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export class WrongSecretError extends Error {}

export function isEncrypted(text: string): boolean {
  return ENCRYPTED.test(text);
}

/** The first line: what an encrypted note shows while locked. */
export function titleLine(text: string): string {
  const nl = text.indexOf("\n");
  return nl < 0 ? text : text.slice(0, nl);
}

export interface NewVault {
  keys: VaultKeys;
  /** To show the user once: see {@link parseRecoveryKey}. */
  recoveryKey: string;
  key: CryptoKey;
}

export async function createVault(password: string, iterations = ITERATIONS): Promise<NewVault> {
  const raw = random(32);
  const recovery = random(32);
  const salt = random(16);
  return {
    keys: {
      kdf: KDF,
      salt: toBase64(salt),
      iterations,
      wrappedKey: await wrap(raw, await passwordKey(password, salt, iterations)),
      recoveryWrappedKey: await wrap(raw, await secretKey(recovery)),
    },
    recoveryKey: formatRecoveryKey(recovery),
    key: await dataKey(raw),
  };
}

/** @throws WrongSecretError if it's not the vault password. */
export async function unlock(keys: VaultKeys, password: string): Promise<CryptoKey> {
  return dataKey(await rawWithPassword(keys, password));
}

/**
 * The data key's bytes, for the device's biometrics to keep (see NativeVaultKey): nowhere else.
 * @throws WrongSecretError if it's not the vault password.
 */
export function rawKey(keys: VaultKeys, password: string): Promise<Uint8Array<ArrayBuffer>> {
  return rawWithPassword(keys, password);
}

/** The data key from its bytes, as {@link rawKey} gave them. */
export function keyFromRaw(raw: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  return dataKey(raw);
}

/** Tells whether bytes are the data key, without being it: its SHA-256, in base64. */
export async function keyCheck(raw: Uint8Array<ArrayBuffer>): Promise<string> {
  return toBase64(new Uint8Array(await crypto.subtle.digest("SHA-256", raw)));
}

/** @throws WrongSecretError if it's not the recovery key. */
export async function unlockWithRecoveryKey(keys: VaultKeys, recoveryKey: string): Promise<CryptoKey> {
  return dataKey(await rawWithRecoveryKey(keys, recoveryKey));
}

/**
 * The same vault with {@code newPassword}, from the current password or the recovery key.
 * @throws WrongSecretError if the one given is wrong.
 */
export async function withNewPassword(keys: VaultKeys, secret: { password: string } | { recoveryKey: string }, newPassword: string,
  iterations = ITERATIONS): Promise<VaultKeys> {
  const raw = "password" in secret ? await rawWithPassword(keys, secret.password) : await rawWithRecoveryKey(keys, secret.recoveryKey);
  const salt = random(16);
  return { ...keys, kdf: KDF, salt: toBase64(salt), iterations, wrappedKey: await wrap(raw, await passwordKey(newPassword, salt, iterations)) };
}

export async function encryptNote(key: CryptoKey, plain: string): Promise<string> {
  const nl = plain.indexOf("\n");
  const title = nl < 0 ? plain : plain.slice(0, nl);
  const iv = random(IV_BYTES);
  const body = await transform(utf8(nl < 0 ? "" : plain.slice(nl)), new CompressionStream("deflate-raw"));
  const encrypted = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, body));
  const payload = new Uint8Array(IV_BYTES + encrypted.length);
  payload.set(iv);
  payload.set(encrypted, IV_BYTES);
  return title + "\n" + PREFIX + toBase64(payload);
}

/** @throws if it isn't an encrypted note's text, or not one of this key's. */
export async function decryptNote(key: CryptoKey, text: string): Promise<string> {
  const match = ENCRYPTED.exec(text);
  if (!match) throw new Error("Not a password protected note.");
  const payload = fromBase64(match[2]);
  const params = { name: "AES-GCM", iv: payload.subarray(0, IV_BYTES) };
  const body = await crypto.subtle.decrypt(params, key, payload.subarray(IV_BYTES))
    // An older note: its title as additional data. Saving it encrypts it without.
    .catch(() => crypto.subtle.decrypt({ ...params, additionalData: utf8(match[1]) }, key, payload.subarray(IV_BYTES)));
  return match[1] + new TextDecoder().decode(await transform(new Uint8Array(body), new DecompressionStream("deflate-raw")));
}

/** 52 base32 characters, in groups of 4. */
function formatRecoveryKey(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
  return out.match(/.{1,4}/g)!.join("-");
}

/** As {@link formatRecoveryKey} writes it, whatever the case, spaces and dashes. Null if it isn't one. */
export function parseRecoveryKey(text: string): Uint8Array<ArrayBuffer> | null {
  const chars = text.toUpperCase().replace(/[\s-]/g, "");
  if (chars.length !== 52) return null;
  const out = new Uint8Array(32);
  let bits = 0;
  let value = 0;
  let at = 0;
  for (const char of chars) {
    const digit = BASE32.indexOf(char);
    if (digit < 0) return null;
    value = ((value << 5) | digit) & 0xffff;
    bits += 5;
    if (bits >= 8) {
      out[at++] = (value >>> (bits - 8)) & 255;
      bits -= 8;
    }
  }
  return out;
}

async function rawWithPassword(keys: VaultKeys, password: string): Promise<Uint8Array<ArrayBuffer>> {
  if (keys.kdf !== KDF) throw new Error("This vault was made by a newer version: reload the page.");
  return unwrap(keys.wrappedKey, await passwordKey(password, fromBase64(keys.salt), keys.iterations), "Wrong password.");
}

async function rawWithRecoveryKey(keys: VaultKeys, recoveryKey: string): Promise<Uint8Array<ArrayBuffer>> {
  const bytes = parseRecoveryKey(recoveryKey);
  if (!bytes) throw new WrongSecretError("That's not a recovery key: 52 letters and digits, in groups of 4.");
  return unwrap(keys.recoveryWrappedKey, await secretKey(bytes), "Wrong recovery key.");
}

async function passwordKey(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey("raw", utf8(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, material, { name: "AES-GCM", length: 256 }, false,
    ["encrypt", "decrypt"]);
}

function secretKey(bytes: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"]);
}

/** Not extractable: the page can use it, not read it. */
function dataKey(raw: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

async function wrap(raw: Uint8Array<ArrayBuffer>, by: CryptoKey): Promise<string> {
  const iv = random(IV_BYTES);
  const wrapped = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, by, raw));
  const out = new Uint8Array(IV_BYTES + wrapped.length);
  out.set(iv);
  out.set(wrapped, IV_BYTES);
  return toBase64(out);
}

async function unwrap(wrapped: string, by: CryptoKey, wrong: string): Promise<Uint8Array<ArrayBuffer>> {
  const bytes = fromBase64(wrapped);
  try {
    return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.subarray(0, IV_BYTES) }, by, bytes.subarray(IV_BYTES)));
  } catch {
    throw new WrongSecretError(wrong);
  }
}

async function transform(data: Uint8Array<ArrayBuffer>, stream: CompressionStream | DecompressionStream): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(stream)).arrayBuffer());
}

function random(bytes: number): Uint8Array<ArrayBuffer> {
  return crypto.getRandomValues(new Uint8Array(bytes));
}

function utf8(text: string): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(text) as Uint8Array<ArrayBuffer>;
}

export function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

export function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}
