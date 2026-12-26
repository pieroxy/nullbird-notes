import { LocalNote } from "../../../common/ts/sync/LocalNote";
import { taskTree } from "../../ts/sync/TaskTree";
import { moveTargets } from "../../ts/utils/MoveTargets";
import { changed, taskName } from "../../ts/utils/TaskText";

function task(id: string, parent?: string, done?: string): LocalNote {
  const options = { rank: id, ...(parent ? { parent } : {}), ...(done ? { done } : {}) };
  return { id, text: id.toUpperCase() + "\ndetails", info: { options } } as unknown as LocalNote;
}

/** Shopping (Butter, DIY (Screws)), Old (done, New), Bills. */
const all = () => taskTree([task("a"), task("a1", "a"), task("a2", "a"), task("a21", "a2"), task("b", undefined, "2026-01-01T00:00:00Z"), task("b1", "b"), task("c")]);
const tree = all();
// The node of another tree: every redraw makes one.
const to = (id: string) => moveTargets(all(), tree.byId.get(id)!).map((t) => [...t.path, t.name].join("/"));

describe("moveTargets", () => {
  test("not itself, those under it, where it is already, nor done tasks; but those under a done one", () => {
    expect(to("a2")).toEqual(["Top level", "A/A1", "B/B1", "C"]);
    expect(to("a21")).toEqual(["Top level", "A", "A/A1", "B/B1", "C"]);
  });

  test("the top level only for a task under another", () => {
    expect(to("a")).toEqual(["B/B1", "C"]);
  });
});

describe("a task's text", () => {
  test("its name is its first line", () => {
    expect(taskName(tree.byId.get("a")!)).toBe("A");
    expect(taskName(taskTree([{ ...task("x"), text: "" }]).roots[0])).toBe("Untitled");
  });

  test("a change to a text that's another one since leaves it as it is", () => {
    expect(changed("- [ ] a", { from: 3, to: 4, insert: "x" })).toBe("- [x] a");
    expect(changed("abc", { from: 0, to: 2 })).toBe("c");
    expect(changed("abc", undefined)).toBe("abc");
  });
});
