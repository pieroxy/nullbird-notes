import { LocalNote } from "../../../common/ts/sync/LocalNote";
import { counts, isFolder, isList, ROOT, sums, TaskNode, taskTree } from "../../ts/sync/TaskTree";

function task(id: string, options: { [key: string]: string } = {}, createdAt = 0): LocalNote {
  return { id, text: id, info: { options, createdAt } } as unknown as LocalNote;
}

/** "a(b c)": b and c under a. */
function shown(nodes: TaskNode[]): string {
  return nodes.map((node) => node.id + (node.children.length ? "(" + shown(node.children) + ")" : "")).join(" ");
}

const tree = (...tasks: LocalNote[]) => shown(taskTree(tasks).roots);

describe("TaskTree", () => {
  test("in the user's order: by rank, then those without one, or a bad one", () => {
    expect(tree(task("a"), task("b", { rank: "k" }), task("c", { rank: "V" }), task("d", { rank: "a0" }), task("e", { rank: "V" }))).toBe("c e b a d");
  });

  test("those without a rank in the order they were created, then by ID", () => {
    expect(tree(task("a", {}, 3), task("b", {}, 1), task("c", { rank: "V" }, 9), task("d", {}, 3))).toBe("c b a d");
  });

  test("counts: each task right under it, done or not; deep, the tasks of the lists under it instead", () => {
    const done = "2026-12-30T12:00:00Z";
    // Groceries(Fruits(Apples Pears+) Bread+ Soon[list])
    const { byId } = taskTree([
      task("groceries"), task("fruits", { parent: "groceries", rank: "a" }), task("apples", { parent: "fruits", rank: "a" }),
      task("pears", { parent: "fruits", rank: "b", done }), task("bread", { parent: "groceries", rank: "b", done }),
      task("soon", { parent: "groceries", rank: "c", list: "true" }), task("misc", { parent: "groceries", rank: "d", list: "folder" }),
      task("tape", { parent: "misc" }),
    ]);
    const groceries = byId.get("groceries")!;
    expect(counts(groceries, false)).toEqual({ open: 2, done: 1, total: 3 });
    expect(counts(groceries, true)).toEqual({ open: 2, done: 2, total: 4 });
    expect(byId.get("misc")!.kind).toBe("folder");
    const card = taskTree([task("card", { list: "folder" })]).byId.get("card")!;
    expect([isList(card), isFolder(card)]).toEqual([false, true]);
    expect(isList(byId.get("soon")!)).toBe(true);
    expect(isList(byId.get("bread")!)).toBe(false);
    expect(counts(byId.get("bread")!, true)).toEqual({ open: 0, done: 1, total: 1 });
  });

  test("what's left: open tasks' own, through the lists that have it; those without one counted apart", () => {
    const done = "2026-12-30T12:00:00Z";
    // Garden[durations](Mow:60 Weed Prune:30+ Shed[durations](Paint:120) Docs(Manual:500))
    const { byId } = taskTree([
      task("garden", { durations: "true" }), task("mow", { parent: "garden", duration: "60" }), task("weed", { parent: "garden" }),
      task("prune", { parent: "garden", duration: "30", done }), task("shed", { parent: "garden", durations: "true" }),
      task("paint", { parent: "shed", duration: "120" }), task("docs", { parent: "garden" }), task("manual", { parent: "docs", duration: "500" }),
    ]);
    expect(sums(byId.get("garden")!, "duration")).toEqual({ left: 180, done: 30, missing: 1 });
    expect(sums(byId.get("garden")!, "effort")).toEqual({ left: 0, done: 0, missing: 2 });
    expect(byId.get("mow")!.duration).toBe(60);
  });

  test("folders by rule: of the template that governs, live; a branch's own template stops it; a list said so is none", () => {
    const done = "2026-12-30T12:00:00Z";
    // Root's template has the rule. Projects(Garden(Mow) Kept[template, no rule](Shed(Paint)) Book[list](Ch1)) Done(x)+
    const { byId } = taskTree([
      task(ROOT, { template: "true", templateFolders: "true" }),
      task("projects"), task("garden", { parent: "projects", done }), task("mow", { parent: "garden" }),
      task("kept", { parent: "projects", template: "true" }), task("shed", { parent: "kept" }), task("paint", { parent: "shed" }),
      task("book", { parent: "projects", list: "true" }), task("ch1", { parent: "book" }),
    ]);
    const folder = (id: string) => byId.get(id)!.folder;
    expect([folder("projects"), folder("garden"), folder("kept"), folder("shed"), folder("book"), folder("mow")]).toEqual([true, true, true, false, false, false]);
    expect(byId.get("garden")!.done).toBeUndefined();
    expect(counts(byId.get("projects")!, false)).toEqual({ open: 1, done: 0, total: 1 });
  });

  test("count options: the default, and those that make no sense, as none", () => {
    const { byId } = taskTree([task("a", { count: "ring", countDeep: "true", hideCount: "true", icon: "🛒" }), task("b", { count: "explode", list: "yes" })]);
    expect(byId.get("a")).toMatchObject({ count: "ring", countDeep: true, hideCount: true, icon: "🛒", kind: "task" });
    expect(byId.get("b")).toMatchObject({ count: "open", countDeep: false, hideCount: false, kind: "task" });
  });

  test("subtasks at any level", () => {
    expect(tree(task("c", { parent: "b" }), task("b", { parent: "a" }), task("a"), task("d", { parent: "a", rank: "V" }))).toBe("a(d b(c))");
  });

  test("a parent that isn't there leaves its tasks at the top level", () => {
    expect(tree(task("a", { parent: "gone" }), task("b", { parent: "a" }))).toBe("a(b)");
  });

  test("the root task is over the top level, and never in it", () => {
    const { roots, root, byId } = taskTree([task("b", { parent: "gone" }), task(ROOT, { whenDone: "move" }), task("a", { parent: ROOT, rank: "V" }), task("c", { parent: "a" })]);
    expect(shown(roots)).toBe("a(c) b");
    expect(root!.children).toBe(roots);
    expect(root!.whenDone).toBe("move");
    expect(roots.map((node) => node.parent)).toEqual([undefined, undefined]);
    expect([...byId.keys()].sort()).toEqual(["a", "b", "c"]);
    expect(taskTree([]).root).toBeUndefined();
  });

  test("a loop hides nothing, and breaks at the same task whatever the order they come in", () => {
    const loop = [task("b", { parent: "c" }), task("c", { parent: "a" }), task("a", { parent: "b" }), task("d", { parent: "c" })];
    expect(tree(...loop)).toBe("a(c(b d))");
    expect(tree(...loop.reverse())).toBe("a(c(b d))");
    expect(tree(task("a", { parent: "a" }))).toBe("a");
  });
});
