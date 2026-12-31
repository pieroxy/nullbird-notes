import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { LocalStore } from "../../../common/ts/sync/LocalStore";
import { SyncEngine } from "../../../common/ts/sync/SyncEngine";
import { FakeServer } from "../../../common/test/sync/FakeServer";
import { until, useInstantDigest } from "../../../common/test/sync/FakeTime";
import { hasButton, ROOT, SHOW_CLEAR, SHOW_HIDE, SHOW_REOPEN, TaskNode } from "../../ts/sync/TaskTree";
import { Tasks } from "../../ts/sync/Tasks";
import { parseTaskList } from "../../ts/utils/TaskList";

/** Two devices of a user, and their server. */
describe("Tasks", () => {
  let server: FakeServer;
  const opened: { engine: SyncEngine; store: LocalStore }[] = [];

  /** Its own copy of the tasks: a store per device. */
  async function device(name: string) {
    const store = await LocalStore.open(name);
    const engine = new SyncEngine(store, server);
    opened.push({ engine, store });
    await engine.start();
    await until(() => engine.status().state === "synced");
    return { engine, tasks: new Tasks(engine) };
  }

  /** "Food(Milk+ Eggs)": Milk, done, and Eggs under Food. */
  function shown({ tasks }: { tasks: Tasks }): string {
    const show = (nodes: TaskNode[]): string => nodes
      .map((n) => n.task.text + (n.done ? "+" : "") + (n.children.length ? "(" + show(n.children) + ")" : "")).join(" ");
    return show(tasks.tree().roots);
  }

  const synced = (...devices: { engine: SyncEngine }[]) => until(() =>
    devices.every(({ engine }) => engine.status().state === "synced" && engine.status().pending === 0));

  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ["setImmediate", "queueMicrotask", "nextTick"] });
    useInstantDigest();
    globalThis.indexedDB = new IDBFactory();
    server = new FakeServer();
  });

  afterEach(async () => {
    for (const { engine, store } of opened.splice(0)) {
      await engine.stop();
      store.close();
    }
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  /** Food(Milk(Oat) Eggs) Bills, on both devices. */
  async function twoDevices() {
    const laptop = await device("laptop");
    const food = laptop.tasks.create("Food");
    const milk = laptop.tasks.create("Milk", food);
    const oat = laptop.tasks.create("Oat", milk);
    const eggs = laptop.tasks.create("Eggs", food);
    const bills = laptop.tasks.create("Bills");
    await synced(laptop);
    const phone = await device("phone");
    expect(shown(phone)).toBe("Food(Milk(Oat) Eggs) Bills");
    return { laptop, phone, food, milk, oat, eggs, bills };
  }

  test("a new task goes last, with its place and parent on the other device too", async () => {
    const { laptop, phone, food } = await twoDevices();
    phone.tasks.create("Bread", food);
    expect(shown(phone)).toBe("Food(Milk(Oat) Eggs Bread) Bills");
    await until(() => shown(laptop) === "Food(Milk(Oat) Eggs Bread) Bills");
  });

  test("a pasted list goes last, in its order, on the other device too", async () => {
    const { laptop, phone, food } = await twoDevices();
    const listed = parseTaskList("- Bread\n  - [x] White\n  - Brown\n- [x] Tea\n- [x] Jam");
    const ids = phone.tasks.createAll(listed, food);
    expect(ids).toHaveLength(3);
    expect(shown(phone)).toBe("Food(Milk(Oat) Eggs Bread(White+ Brown) Tea+ Jam+) Bills");
    const [tea, jam] = ids.slice(1).map((id) => phone.tasks.tree().byId.get(id)!.done!);
    expect(tea > jam).toBe(true);
    await until(() => shown(laptop) === "Food(Milk(Oat) Eggs Bread(White+ Brown) Tea+ Jam+) Bills");

    phone.tasks.delete(...ids);
    await until(() => shown(laptop) === "Food(Milk(Oat) Eggs) Bills");
    phone.tasks.createAll(parseTaskList("One\nTwo"));
    expect(shown(phone)).toBe("Food(Milk(Oat) Eggs) Bills One Two");
  });

  test("a long list syncs whole", async () => {
    const [laptop, phone] = [await device("laptop"), await device("phone")];
    laptop.tasks.createAll(parseTaskList(Array.from({ length: 450 }, (_, i) => (i % 3 ? "  - " : "- ") + i).join("\n")));
    const all = shown(laptop);
    expect(all).toMatch(/^0\(1 2\) 3\(4 5\) .* 447\(448 449\)$/);
    await until(() => shown(phone) === all);
  });

  test("tasks moved on two devices at once are both where they were put", async () => {
    const { laptop, phone, food, eggs, bills } = await twoDevices();
    laptop.tasks.move(eggs, food, 0);
    phone.tasks.move(bills, undefined, 0);
    await until(() => [laptop, phone].every((d) => shown(d) === "Bills Food(Eggs Milk(Oat))"));
  });

  test("put in order among those shown with it: not the done ones shown apart", async () => {
    const [laptop, phone] = [await device("laptop"), await device("phone")];
    const food = laptop.tasks.create("Food");
    const [a, b, c, d] = ["A", "B", "C", "D"].map((text) => laptop.tasks.create(text, food));
    laptop.tasks.complete(b);
    laptop.tasks.reorder(d, 2);
    expect(shown(laptop)).toBe("Food(A B+ D C)");
    laptop.tasks.reorder(b, 0);
    expect(shown(laptop)).toBe("Food(B+ A D C)");
    laptop.tasks.reorder(b, 1);
    laptop.tasks.reorder(d, 3);
    expect(shown(laptop)).toBe("Food(A B+ C D)");

    laptop.tasks.setWhenDone(food, "move");
    expect(laptop.tasks.ordered(food).map((task) => task.id)).toEqual([a, c, d]);
    laptop.tasks.reorder(d, 0);
    expect(shown(laptop)).toBe("Food(D A B+ C)");
    laptop.tasks.reorder(d, 1);
    expect(shown(laptop)).toBe("Food(A B+ D C)");
    laptop.tasks.reorder(a, 2);
    expect(shown(laptop)).toBe("Food(B+ D C A)");
    laptop.tasks.reorder(c, 0);
    await synced(laptop, phone);
    expect(shown(phone)).toBe("Food(B+ C D A)");
    expect(phone.tasks.tree().byId.get(food)!.whenDone).toBe("move");
    phone.tasks.setWhenDone(food, undefined);
    expect(phone.tasks.ordered(food).map((task) => task.id)).toEqual([b, c, d, a]);
  });

  test("to another parent, back to the top, never under itself", async () => {
    const { laptop, phone, food, milk, oat, bills } = await twoDevices();
    expect(laptop.tasks.move(food, oat, 0)).toBe(false);
    expect(laptop.tasks.move(food, food, 0)).toBe(false);
    expect(laptop.tasks.move(milk, "gone", 0)).toBe(false);
    expect(shown(laptop)).toBe("Food(Milk(Oat) Eggs) Bills");

    expect(laptop.tasks.move(milk, bills, 5)).toBeTruthy();
    expect(laptop.tasks.move(oat, undefined, 1)).toBeTruthy();
    expect(shown(laptop)).toBe("Food(Eggs) Oat Bills(Milk)");
    await until(() => shown(phone) === "Food(Eggs) Oat Bills(Milk)");
  });

  test("a move the server ignores goes back, with no error, and the rest of the change stays", async () => {
    const { laptop, phone, food, bills } = await twoDevices();
    // As TaskService: Food is under Bills by then.
    server.onMeta = (change) => {
      if (change.noteId !== bills || !change.setOptions?.parent) return change;
      const { parent: _parent, rank: _rank, ...rest } = change.setOptions;
      return { ...change, setOptions: rest };
    };
    laptop.tasks.move(food, bills, 0);
    phone.tasks.move(bills, food, 0);
    phone.tasks.complete(bills);

    await until(() => [laptop, phone].every((d) => shown(d) === "Bills+(Food(Milk(Oat) Eggs))"));
    await synced(laptop, phone);
    expect(phone.engine.status().noteErrors).toBe(0);
  });

  test("completing leaves subtasks open, and tells how many there are", async () => {
    const { laptop, phone, food, milk, eggs } = await twoDevices();
    laptop.tasks.complete(eggs);
    expect(laptop.tasks.openSubtasks(food)).toBe(2);
    expect(laptop.tasks.openSubtasks(eggs)).toBe(0);
    laptop.tasks.complete(food);
    await until(() => shown(phone) === "Food+(Milk(Oat) Eggs+) Bills");

    const date = phone.tasks.tree().byId.get(food)!.done;
    phone.tasks.complete(food);
    expect(phone.tasks.tree().byId.get(food)!.done).toBe(date);
    phone.tasks.reopen(food);
    phone.tasks.complete(milk);
    await until(() => shown(laptop) === "Food(Milk+(Oat) Eggs+) Bills");
  });

  test("deleted and restored with everything under it, from another device", async () => {
    const { laptop, phone, food, eggs } = await twoDevices();
    laptop.tasks.delete(eggs);
    laptop.tasks.delete(food);
    expect(shown(laptop)).toBe("Bills");
    await until(() => shown(phone) === "Bills");
    await synced(laptop, phone);

    await phone.tasks.restore(food);
    expect(shown(phone)).toBe("Food(Milk(Oat) Eggs) Bills");
    await until(() => shown(laptop) === "Food(Milk(Oat) Eggs) Bills");
  });

  test("due by a day: open ones by date and time, at any level, not under a task done; those asked for even done", async () => {
    const { laptop, phone, food, milk, oat, eggs, bills } = await twoDevices();
    const now = new Date(2026, 11, 30, 12, 0);
    const due = (also?: Set<string>) => phone.tasks.dueBy(now, also).map((n) => n.task.text).join(" ");
    laptop.tasks.setDue(bills, "2026-12-30");
    laptop.tasks.setDue(eggs, "2026-12-30T18:00");
    laptop.tasks.setDue(oat, "2026-12-29");
    laptop.tasks.setDue(food, "2026-12-31");
    await until(() => due() === "Oat Eggs Bills");
    laptop.tasks.complete(milk);
    await until(() => due() === "Eggs Bills");
    laptop.tasks.complete(bills);
    await until(() => due() === "Eggs");
    expect(due(new Set([bills]))).toBe("Eggs Bills");
    laptop.tasks.setDue(eggs, undefined);
    await until(() => due() === "");
  });

  test("templates: new and moved tasks take the nearest one; applied, those it governs; undone, back", async () => {
    const { laptop, food, milk, oat, eggs, bills } = await twoDevices();
    const { tasks } = laptop;
    const count = (id: string) => tasks.tree().byId.get(id)!.count;
    tasks.createTemplate(food);
    tasks.setTemplateValue(food, "count", "ring");
    tasks.createTemplate(milk);
    tasks.setTemplateValue(milk, "count", "percent");
    expect(count(tasks.create("Bread", food))).toBe("ring");
    expect(count(tasks.create("Soy", milk))).toBe("percent");
    expect(count(tasks.create("Rent", bills))).toBe("open");
    const [pasted] = tasks.createAll(parseTaskList("- Jam\n  - Apricot"), eggs);
    expect(count(pasted)).toBe("ring");
    expect(count(tasks.tree().byId.get(pasted)!.children[0].id)).toBe("ring");

    const preview = tasks.templatePreview(food)!;
    expect(preview.change.map((n) => n.task.text).sort()).toEqual(["Eggs", "Milk"]);
    expect(preview.same.length).toBe(3);
    expect(preview.kept).toBe(2);
    expect(preview.blockers.map((n) => n.task.text)).toEqual(["Milk"]);
    const restore = tasks.applyTemplate(food);
    expect([count(milk), count(eggs), count(oat)]).toEqual(["ring", "ring", "open"]);
    restore();
    expect([count(milk), count(eggs)]).toEqual(["open", "open"]);

    const moved = tasks.move(bills, food, 0);
    expect(count(bills)).toBe("ring");
    tasks.move(bills, undefined, 1);
    (moved as () => void)();
    expect(count(bills)).toBe("open");
    tasks.move(oat, eggs, 0);
    expect(count(oat)).toBe("ring");
    tasks.removeTemplate(food);
    expect(tasks.tree().byId.get(food)!.template).toBeUndefined();
  });

  test("starred: the last starred last, in the user's order, back in its place starred again; gone while deleted", async () => {
    const { laptop, phone, milk, eggs, bills } = await twoDevices();
    const starred = ({ tasks }: { tasks: Tasks }) => tasks.starred().map((n) => n.task.text).join(" ");
    laptop.tasks.setStarred(bills, true);
    await until(() => starred(phone) === "Bills");
    phone.tasks.setStarred(milk, true);
    await until(() => [laptop, phone].every((d) => starred(d) === "Bills Milk"));

    laptop.tasks.moveStarred(milk, 0);
    await until(() => [laptop, phone].every((d) => starred(d) === "Milk Bills"));
    laptop.tasks.setStarred(milk, false);
    laptop.tasks.setStarred(eggs, true);
    expect(starred(laptop)).toBe("Bills Eggs");
    laptop.tasks.setStarred(milk, true);
    await until(() => [laptop, phone].every((d) => starred(d) === "Milk Bills Eggs"));

    const deleted = laptop.tasks.delete(milk);
    await until(() => starred(phone) === "Bills Eggs");
    await laptop.tasks.undelete(deleted);
    await until(() => [laptop, phone].every((d) => starred(d) === "Milk Bills Eggs"));
  });

  test("what undoes a delete leaves the address out: the server's to set, kept with the task", async () => {
    const { laptop, food } = await twoDevices();
    laptop.engine.setOptionValue(food, "mail", "6f0c1e7a-1b2c-4d3e-8f90-a1b2c3d4e5f6");
    const deleted = laptop.tasks.delete(food);
    expect(deleted.find((task) => task.id === food)!.options).not.toHaveProperty("mail");
  });

  test("undoing a delete brings back what it deleted, and no more", async () => {
    const { laptop, phone, food, eggs, bills } = await twoDevices();
    laptop.tasks.delete(eggs);
    laptop.tasks.complete(bills);
    const deleted = laptop.tasks.delete(food, bills);
    await until(() => shown(phone) === "");
    await laptop.tasks.undelete(deleted);
    await until(() => [laptop, phone].every((d) => shown(d) === "Food(Milk(Oat)) Bills+"));
  });

  test("ticked, deleted, then undone while the server can't be reached: still ticked", async () => {
    const { laptop, phone, food, eggs } = await twoDevices();
    server.failNext = 6;
    laptop.tasks.complete(eggs);
    const deleted = laptop.tasks.delete(eggs);
    await until(() => laptop.engine.get(eggs)?.pending?.deleted === true);
    await laptop.tasks.undelete(deleted);
    laptop.tasks.edit(food, "Groceries");
    await until(() => shown(phone) === "Groceries(Milk(Oat) Eggs+) Bills");
    await synced(laptop);
    expect(shown(laptop)).toBe("Groceries(Milk(Oat) Eggs+) Bills");
  });

  test("undoes the delete of tasks the server never had, in their place", async () => {
    const { laptop, phone, food, eggs } = await twoDevices();
    server.failNext = 1_000;
    laptop.tasks.create("Bread", food);
    const list = laptop.tasks.create("Hardware");
    const nails = laptop.tasks.create("Nails", list);
    laptop.tasks.create("Steel", nails);
    laptop.tasks.move(eggs, list, 5);
    laptop.tasks.complete(nails);
    const before = shown(laptop);
    expect(before).toBe("Food(Milk(Oat) Bread) Bills Hardware(Nails+(Steel) Eggs)");

    const deleted = laptop.tasks.delete(list);
    expect(shown(laptop)).toBe("Food(Milk(Oat) Bread) Bills");
    await laptop.tasks.undelete(deleted);
    expect(shown(laptop)).toBe(before);
    server.failNext = 0;
    await until(() => shown(phone) === before);
  });

  test("clears the done tasks with nothing open under them", async () => {
    const { laptop, food, milk, oat, eggs } = await twoDevices();
    laptop.tasks.complete(milk);
    laptop.tasks.complete(eggs);
    expect(laptop.tasks.clearable(food)).toEqual([eggs]);
    laptop.tasks.complete(oat);
    expect(laptop.tasks.clearable(food)).toEqual([milk, eggs]);
    expect(laptop.tasks.clearable()).toEqual([]);
    laptop.tasks.complete(food);
    expect(laptop.tasks.clearable()).toEqual([food]);
  });

  test("reopens the done ones right under a task, and completes them again as they were", async () => {
    const { laptop, phone, food, milk, oat, eggs } = await twoDevices();
    for (const id of [oat, milk, eggs]) laptop.tasks.complete(id);
    const doneAt = () => laptop.tasks.tree().byId.get(milk)!.done;
    const before = doneAt();
    const { count, undo } = laptop.tasks.reopenAll(food);
    expect(count).toBe(2);
    await until(() => shown(phone) === "Food(Milk(Oat+) Eggs) Bills");
    await synced(laptop, phone);

    jest.setSystemTime(Date.now() + 1000);
    phone.tasks.delete(eggs);
    await until(() => shown(laptop) === "Food(Milk(Oat+)) Bills");
    undo();
    expect(shown(laptop)).toBe("Food(Milk+(Oat+)) Bills");
    expect(doneAt()).toBe(before);
  });

  test("moved past hidden ones, a task goes next to those shown", async () => {
    const { tasks } = await device("laptop");
    const [a, b, , d] = ["A", "B", "C", "D"].map((text) => tasks.create(text));
    tasks.complete(b);
    expect(tasks.ordered(undefined, true).map((task) => task.task.text)).toEqual(["A", "C", "D"]);
    tasks.reorder(d, 1, true);
    expect(shown({ tasks })).toBe("A B+ D C");
    tasks.reorder(a, 2, true);
    expect(shown({ tasks })).toBe("B+ D C A");
  });

  test("the buttons that apply, and are on", async () => {
    const { tasks } = await device("laptop");
    const id = tasks.create("Food");
    const on = () => ([SHOW_HIDE, SHOW_REOPEN, SHOW_CLEAR] as const).filter((button) => hasButton(tasks.tree().byId.get(id)!, button));
    expect(on()).toEqual([]);
    for (const button of [SHOW_HIDE, SHOW_REOPEN, SHOW_CLEAR] as const) tasks.setButton(id, button, true);
    expect(on()).toEqual([SHOW_HIDE, SHOW_REOPEN, SHOW_CLEAR]);
    for (const apart of ["move", "expire"] as const) {
      tasks.setWhenDone(id, apart);
      expect(on()).toEqual([SHOW_REOPEN, SHOW_CLEAR]);
    }
    tasks.setWhenDone(id, "delete");
    expect(on()).toEqual([]);
    tasks.setWhenDone(id, undefined);
    tasks.setButton(id, SHOW_REOPEN, false);
    expect(on()).toEqual([SHOW_HIDE, SHOW_CLEAR]);
  });

  test("the top level has settings as any list, in the root task", async () => {
    server.write(ROOT, "");
    const { laptop, phone, food, bills, milk } = await twoDevices();
    expect(shown(phone)).toBe("Food(Milk(Oat) Eggs) Bills");
    laptop.tasks.setWhenDone(ROOT, "move");
    laptop.tasks.setButton(ROOT, SHOW_CLEAR, true);
    laptop.tasks.complete(bills);
    await until(() => phone.tasks.list().node?.whenDone === "move" && phone.tasks.ordered().length === 1);
    await synced(laptop, phone);
    expect(phone.tasks.ordered().map((task) => task.id)).toEqual([food]);
    expect(hasButton(phone.tasks.list().node!, SHOW_CLEAR)).toBe(true);
    expect(phone.tasks.clearable(ROOT)).toEqual([bills]);

    laptop.tasks.complete(milk);
    jest.setSystemTime(Date.now() + 25 * 3600 * 1000);
    expect(laptop.tasks.expired(ROOT)).toEqual([bills]);
    expect(laptop.tasks.reopenAll(ROOT).count).toBe(1);
    expect(shown(laptop)).toBe("Food(Milk+(Oat) Eggs) Bills");
  });

  test("those done for a day expire, with all those under them", async () => {
    const { laptop, food, milk, oat, eggs } = await twoDevices();
    laptop.tasks.complete(milk);
    laptop.tasks.complete(eggs);
    jest.setSystemTime(Date.now() + 20 * 3600 * 1000);
    laptop.tasks.complete(oat);
    expect(laptop.tasks.expired(food)).toEqual([]);
    jest.setSystemTime(Date.now() + 4 * 3600 * 1000);
    expect(laptop.tasks.expired(food)).toEqual([eggs]);
    jest.setSystemTime(Date.now() + 20 * 3600 * 1000);
    expect(laptop.tasks.expired(food)).toEqual([milk, eggs]);
  });

  test("a new task never shows without its parent on the other device", async () => {
    const { laptop, phone, food } = await twoDevices();
    const seen = new Set<string>();
    phone.engine.onChange(() => seen.add(shown(phone)));
    laptop.tasks.create("Bread", food);
    await until(() => shown(phone).includes("Bread"));
    expect([...seen].filter((s) => s.includes("Bread"))).toEqual(["Food(Milk(Oat) Eggs Bread) Bills"]);
  });

  test("a subtask restored alone is at the top level, then back under its parent once that's restored", async () => {
    const { laptop, food, milk } = await twoDevices();
    laptop.tasks.delete(food);
    await laptop.tasks.restore(milk);
    expect(shown(laptop)).toBe("Milk(Oat) Bills");
    await laptop.tasks.restore(food);
    expect(shown(laptop)).toBe("Food(Milk(Oat) Eggs) Bills");
  });

  test("a subtask added while its parent was deleted elsewhere isn't lost", async () => {
    const { laptop, phone, food } = await twoDevices();
    laptop.tasks.delete(food);
    phone.tasks.create("Bread", food);
    await until(() => [laptop, phone].every((d) => shown(d).split(" ").sort().join(" ") === "Bills Bread"));
  });

  test("restores everything or nothing when the server can't be reached for a text", async () => {
    const { laptop, food, oat } = await twoDevices();
    laptop.tasks.delete(food);
    await synced(laptop);
    // Never had the tasks: only knows they're in the trash.
    const tablet = await device("tablet");
    const trashedText = server.trashedText.bind(server);
    server.trashedText = async (id) => {
      if (id === oat) throw new Error("Cannot reach the server.");
      return trashedText(id);
    };
    await expect(tablet.tasks.restore(food)).rejects.toThrow("Cannot reach the server.");
    expect(shown(tablet)).toBe("Bills");
  });
});
