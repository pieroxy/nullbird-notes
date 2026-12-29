import { LocalNote } from "../../../common/ts/sync/LocalNote";
import { ROOT, TaskNode, taskTree } from "../../ts/sync/TaskTree";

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
