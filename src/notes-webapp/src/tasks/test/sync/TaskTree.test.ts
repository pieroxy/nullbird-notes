import { LocalNote } from "../../../common/ts/sync/LocalNote";
import { TaskNode, taskTree } from "../../ts/sync/TaskTree";

function task(id: string, options: { [key: string]: string } = {}): LocalNote {
  return { id, text: id, info: { options } } as unknown as LocalNote;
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

  test("subtasks at any level", () => {
    expect(tree(task("c", { parent: "b" }), task("b", { parent: "a" }), task("a"), task("d", { parent: "a", rank: "V" }))).toBe("a(d b(c))");
  });

  test("a parent that isn't there leaves its tasks at the top level", () => {
    expect(tree(task("a", { parent: "gone" }), task("b", { parent: "a" }))).toBe("a(b)");
  });

  test("a loop hides nothing, and breaks at the same task whatever the order they come in", () => {
    const loop = [task("b", { parent: "c" }), task("c", { parent: "a" }), task("a", { parent: "b" }), task("d", { parent: "c" })];
    expect(tree(...loop)).toBe("a(c(b d))");
    expect(tree(...loop.reverse())).toBe("a(c(b d))");
    expect(tree(task("a", { parent: "a" }))).toBe("a");
  });
});
