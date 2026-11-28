import "fake-indexeddb/auto";
import { forceCloseDatabase, IDBFactory } from "fake-indexeddb";
import { LocalNote } from "../../../ts/sync/LocalNote";
import { LocalStore, StoreDeletedError, StoreUpgradedError } from "../../../ts/sync/LocalStore";

function note(id: string, text: string, extra: Partial<LocalNote> = {}): LocalNote {
  return { id, baseRevision: 0, baseText: "", text, deleted: false, dirty: true, editedAt: 1, ...extra };
}

const byId = (notes: LocalNote[]) => [...notes].sort((a, b) => a.id.localeCompare(b.id));

/** The store's connection. */
const connectionOf = (store: LocalStore) => (store as unknown as { db: IDBDatabase }).db;

/** Closes it as the browser would, with a close event (fake-indexeddb types its argument wrong). */
const closeAsBrowser = (store: LocalStore) => forceCloseDatabase(connectionOf(store) as unknown as typeof IDBDatabase);

/** Another tab asks for version {@code version}: given up when {@code abort}, kept otherwise. */
const upgradeElsewhere = (version: number, abort: boolean) => new Promise<void>((resolve) => {
  const request = indexedDB.open("notes-alice", version);
  request.onupgradeneeded = () => {
    if (abort) request.transaction!.abort();
  };
  request.onsuccess = () => {
    request.result.close();
    resolve();
  };
  request.onerror = (event) => {
    event.preventDefault();
    resolve();
  };
});

const deleteDatabase = (name: string) => new Promise<void>((resolve, reject) => {
  const request = indexedDB.deleteDatabase(name);
  request.onsuccess = () => resolve();
  request.onerror = () => reject(request.error);
});

describe("LocalStore", () => {
  let store: LocalStore;

  beforeEach(async () => {
    globalThis.indexedDB = new IDBFactory();
    store = await LocalStore.open("alice");
  });

  afterEach(() => store.close());

  test("starts empty", async () => {
    expect(await store.getAllNotes()).toEqual([]);
    expect(await store.getMeta()).toBeUndefined();
  });

  test("saves notes and replaces them by id", async () => {
    await store.putNotes([note("a", "one"), note("b", "two")]);
    await store.putNotes([note("a", "one, edited")]);

    expect(byId(await store.getAllNotes())).toEqual([note("a", "one, edited"), note("b", "two")]);
  });

  test("keeps every field, nested ones included, and any text", async () => {
    const full = note("a", "Café ☕ " + String.fromCharCode(0xd83d, 0xde00) + "\n".repeat(3) + "x".repeat(1_000_000), {
      info: {
        id: "a", revision: 3, seq: 7, createdAt: 10, modifiedAt: 20, deleted: false, title: "Café", size: 42, contentHash: "h",
        tags: ["work", "Café"], options: { nowrap: "true" },
      },
      baseRevision: 3, baseText: "base", basedOnChangeId: "c0",
      pending: { changeId: "c1", submitted: "sent", deleted: false },
      error: { reason: "TOO_LARGE", message: "too big" },
      forceFull: true,
    });
    await store.putNotes([full]);

    expect(await store.getAllNotes()).toEqual([full]);
  });

  test("saves a batch atomically: nothing when one note is invalid", async () => {
    await store.putNotes([note("a", "before")]);
    const invalid = { text: "no id" } as unknown as LocalNote;

    await expect(store.putNotes([note("a", "after"), note("b", "new"), invalid])).rejects.toBeDefined();
    expect(await store.getAllNotes()).toEqual([note("a", "before")]);
  });

  test("removes a note", async () => {
    await store.putNotes([note("a", "one"), note("b", "two")]);
    await store.removeNote("a");

    expect(await store.getAllNotes()).toEqual([note("b", "two")]);
  });

  test("saves the sync state", async () => {
    await store.putMeta({ deviceId: "d1", cursor: 0 });
    await store.putMeta({ deviceId: "d1", storeId: "s1", cursor: 42 });

    expect(await store.getMeta()).toEqual({ deviceId: "d1", storeId: "s1", cursor: 42 });
  });

  test("keeps everything across a reopen", async () => {
    await store.putNotes([note("a", "kept")]);
    await store.putMeta({ deviceId: "d1", cursor: 5 });
    store.close();

    store = await LocalStore.open("alice");
    expect(await store.getAllNotes()).toEqual([note("a", "kept")]);
    expect(await store.getMeta()).toEqual({ deviceId: "d1", cursor: 5 });
  });

  test("keeps users apart", async () => {
    await store.putNotes([note("a", "alice's")]);
    const bob = await LocalStore.open("bob");
    try {
      expect(await bob.getAllNotes()).toEqual([]);
      await bob.putNotes([note("a", "bob's")]);
      expect(await store.getAllNotes()).toEqual([note("a", "alice's")]);
    } finally {
      bob.close();
    }
  });

  test("destroy wipes the user's data, even while it is still open", async () => {
    await store.putNotes([note("a", "secret")]);
    await store.putMeta({ deviceId: "d1", cursor: 5 });
    const bob = await LocalStore.open("bob");
    await bob.putNotes([note("b", "bob's")]);

    await LocalStore.destroy("alice");

    store = await LocalStore.open("alice");
    expect(await store.getAllNotes()).toEqual([]);
    expect(await store.getMeta()).toBeUndefined();
    expect(await bob.getAllNotes()).toEqual([note("b", "bob's")]);
    bob.close();
  });

  describe("when the browser closes the connection (idle tab, storage pressure)", () => {
    test("opens it again at the next use, everything kept, and says why", async () => {
      const log = jest.spyOn(console, "log").mockImplementation(() => undefined);
      await store.putNotes([note("a", "before")]);
      closeAsBrowser(store);

      await store.putNotes([note("b", "after")]);
      expect(byId(await store.getAllNotes())).toEqual([note("a", "before"), note("b", "after")]);
      expect(log).toHaveBeenCalledWith("Local database reopened (connection closed by the browser).");
      log.mockRestore();
    });

    test("opens it again when it's closing, before its close event", async () => {
      await store.putMeta({ deviceId: "d1", cursor: 5 });
      connectionOf(store).close();

      expect(await store.getMeta()).toEqual({ deviceId: "d1", cursor: 5 });
    });

    test("opens it once for concurrent operations", async () => {
      closeAsBrowser(store);
      const open = jest.spyOn(indexedDB, "open");

      await Promise.all([store.putNotes([note("a", "one")]), store.getMeta(), store.getAllNotes()]);
      expect(open).toHaveBeenCalledTimes(1);
    });

    test("doesn't create it again empty if it's gone (site data cleared)", async () => {
      await store.putNotes([note("a", "kept on the server only")]);
      closeAsBrowser(store);
      await deleteDatabase("notes-alice");

      await expect(store.putNotes([note("b", "new")])).rejects.toBeInstanceOf(StoreDeletedError);
      await expect(store.getAllNotes()).rejects.toBeInstanceOf(StoreDeletedError);
      expect((await indexedDB.databases()).map((db) => db.name)).not.toContain("notes-alice");
    });
  });

  test("deleted from another tab (logging out there), refuses for good", async () => {
    await store.putNotes([note("a", "secret")]);
    await LocalStore.destroy("alice");

    await expect(store.getAllNotes()).rejects.toBeInstanceOf(StoreDeletedError);
    await expect(store.putNotes([note("b", "new")])).rejects.toBeInstanceOf(StoreDeletedError);
  });

  test("asked for by another tab that then gives up (an aborted upgrade), carries on", async () => {
    const log = jest.spyOn(console, "log").mockImplementation(() => undefined);
    await store.putNotes([note("a", "kept")]);
    await upgradeElsewhere(2, true);

    await store.putNotes([note("b", "after")]);
    expect(byId(await store.getAllNotes())).toEqual([note("a", "kept"), note("b", "after")]);
    expect(log).toHaveBeenCalledWith("Local database reopened (connection closed for another tab).");
    log.mockRestore();
  });

  test("upgraded by a newer version of the app in another tab, refuses for good", async () => {
    await upgradeElsewhere(2, false);

    await expect(store.getAllNotes()).rejects.toBeInstanceOf(StoreUpgradedError);
    await expect(store.putMeta({ deviceId: "d1", cursor: 0 })).rejects.toBeInstanceOf(StoreUpgradedError);
  });

  test("closed here, stays closed", async () => {
    store.close();
    const open = jest.spyOn(indexedDB, "open");

    await expect(store.getAllNotes()).rejects.toMatchObject({ name: "InvalidStateError" });
    expect(open).not.toHaveBeenCalled();
    store = await LocalStore.open("alice");
  });
});
