import { NoteDefaults, TagOptions, TagOptionsChange, TagOrder } from "../../../common/ts/auto/api-types";
import { TagMove } from "./TagOrder";
import { LocalNote } from "./LocalNote";

/** Sync state of the device, stored alongside the notes. */
export interface SyncMeta {
  deviceId: string;
  /** Absent until the first page of changes. */
  storeId?: string;
  cursor: number;
  /** The server's tag order: absent while the user never ordered their tags. */
  tagOrder?: TagOrder;
  /** Tag moves the server hasn't confirmed yet, oldest first (see TagOrder.ts). */
  tagMoves?: TagMove[];
  /** Each tag's options, as the server last said: absent before it said. */
  tagOptions?: { [tag: string]: TagOptions };
  /** Tag options changes the server hasn't confirmed yet, oldest first. */
  tagOptionsChanges?: TagOptionsChange[];
  /** The user's defaults for their notes, as the server last said: absent before it said. */
  noteDefaults?: NoteDefaults;
  /** The user's defaults as changed on this device, until the server confirms them. */
  noteDefaultsChange?: NoteDefaults;
}

const NOTES = "notes";
const META = "meta";
const META_KEY = "sync";

/** The database can't be used anymore from this page: only a reload starts over. */
export abstract class StoreGoneError extends Error {}

/**
 * This device's copy of the notes was deleted while the page had it open: another tab logged out
 * (see {@link LocalStore.destroy}), or the user cleared the site's data.
 */
export class StoreDeletedError extends StoreGoneError {
  constructor() {
    super("This device's copy of your notes was deleted (logged out in another tab, or site data cleared): reload the page.");
    this.name = "StoreDeletedError";
  }
}

/** Another tab, running a newer version of the app, upgraded the database. */
export class StoreUpgradedError extends StoreGoneError {
  constructor() {
    super("A newer version of the app is open in another tab: reload the page.");
    this.name = "StoreUpgradedError";
  }
}

/**
 * One IndexedDB database per user, so that two accounts on one browser never mix.
 * <p>
 * The connection may be closed from outside: by the browser (a tab idle for long, storage pressure,
 * a crash of its storage), or for another tab (deleting the database, or upgrading it). It's opened
 * again at the next use, which tells what happened: still there, it's used as before; deleted, or
 * upgraded, it's left alone ({@link StoreGoneError}): never created again empty.
 */
export class LocalStore {
  private db: IDBDatabase;
  /** By {@link close}: for good. */
  private closed = false;
  /** Found deleted or upgraded when opening it again: for good. */
  private gone?: StoreGoneError;
  /** Closed from outside, and why: opened again at the next use. */
  private lost?: string;
  private reopening?: Promise<void>;

  private constructor(private readonly username: string, db: IDBDatabase) {
    this.db = db;
    this.watch(db);
  }

  static async open(username: string): Promise<LocalStore> {
    return new LocalStore(username, await openDatabase(LocalStore.databaseName(username), true));
  }

  /** Deletes the user's local data for good (logging out). */
  static destroy(username: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const request = indexedDB.deleteDatabase(LocalStore.databaseName(username));
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
      // Another tab still has it open: it closes on versionchange (see watch), then this succeeds.
      request.onblocked = () => undefined;
    });
  }

  close() {
    this.closed = true;
    this.db.close();
  }

  getAllNotes(): Promise<LocalNote[]> {
    return this.request(NOTES, "readonly", (store) => store.getAll());
  }

  /** In one transaction: all of them are saved, or none. */
  async putNotes(notes: LocalNote[]): Promise<void> {
    const transaction = await this.transaction(NOTES, "readwrite");
    return new Promise((resolve, reject) => {
      const store = transaction.objectStore(NOTES);
      try {
        for (const note of notes) store.put(note);
      } catch (e) {
        // A put that throws (e.g. no id) doesn't stop the transaction: the ones before it would commit.
        transaction.abort();
        reject(e);
        return;
      }
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
      // Committed now, not once the page next goes idle: a tab closed right after typing is torn
      // down before that, and a transaction left uncommitted is lost with it.
      transaction.commit();
    });
  }

  removeNote(id: string): Promise<void> {
    return this.request(NOTES, "readwrite", (store) => store.delete(id)).then(() => undefined);
  }

  getMeta(): Promise<SyncMeta | undefined> {
    return this.request(META, "readonly", (store) => store.get(META_KEY));
  }

  putMeta(meta: SyncMeta): Promise<void> {
    return this.request(META, "readwrite", (store) => store.put(meta, META_KEY)).then(() => undefined);
  }

  private async request<T>(storeName: string, mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const transaction = await this.transaction(storeName, mode);
    return new Promise((resolve, reject) => {
      const request = run(transaction.objectStore(storeName));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  /** On the connection, opened again first if the browser closed it. */
  private async transaction(storeName: string, mode: IDBTransactionMode): Promise<IDBTransaction> {
    this.checkUsable();
    if (this.lost) await this.reopen();
    try {
      return this.db.transaction(storeName, mode);
    } catch (e) {
      // Closing, and its close event not fired yet: the browser's doing, unless it was ours.
      if (!(e instanceof DOMException && e.name === "InvalidStateError")) throw e;
      this.checkUsable();
      this.lost ??= "closing, before its close event";
      await this.reopen();
      return this.db.transaction(storeName, mode);
    }
  }

  private checkUsable() {
    if (this.gone) throw this.gone;
    if (this.closed) throw new DOMException("The store is closed.", "InvalidStateError");
  }

  /** Once at a time: concurrent operations wait for the same opening. Logged: it shows why. */
  private reopen(): Promise<void> {
    const why = this.lost ?? "closed";
    this.reopening ??= openDatabase(LocalStore.databaseName(this.username), false)
      .then((db) => {
        if (this.closed || this.gone) {
          db.close();
          this.checkUsable();
        }
        this.db = db;
        this.lost = undefined;
        this.watch(db);
        console.log("Local database reopened (connection " + why + ").");
      }, (e) => {
        if (e instanceof StoreGoneError) this.gone = e;
        console.log("Local database not reopened (connection " + why + "): " + (e instanceof Error ? e.message : String(e)));
        throw e;
      })
      .finally(() => {
        this.reopening = undefined;
      });
    return this.reopening;
  }

  private watch(db: IDBDatabase) {
    // Another tab deletes the database (see destroy) or upgrades it: it waits for this connection to
    // close. Or it asked, then gave up: opening it again tells.
    db.onversionchange = () => {
      this.lost = "closed for another tab";
      db.close();
    };
    // Not fired for close(): only when the browser closes it.
    db.onclose = () => {
      if (db === this.db) this.lost = "closed by the browser";
    };
  }

  private static databaseName(username: string): string {
    return "notes-" + username;
  }
}

/**
 * @param create whether to create the database if it doesn't exist; otherwise it's left absent, and
 *     the promise fails with {@link StoreDeletedError}. Upgraded past this version by a newer build:
 *     {@link StoreUpgradedError}.
 */
function openDatabase(name: string, create: boolean): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let missing = false;
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = (event) => {
      if (!create && event.oldVersion === 0) {
        missing = true;
        request.transaction!.abort();
        return;
      }
      request.result.createObjectStore(NOTES, { keyPath: "id" });
      request.result.createObjectStore(META);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      if (missing) reject(new StoreDeletedError());
      else if (request.error?.name === "VersionError") reject(new StoreUpgradedError());
      else reject(request.error);
    };
  });
}
