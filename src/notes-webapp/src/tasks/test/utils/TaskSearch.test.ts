import { LocalNote } from "../../../common/ts/sync/LocalNote";
import { SearchIndex } from "../../../common/ts/utils/Search";
import { taskTree } from "../../ts/sync/TaskTree";
import { hasIs, parseTaskQuery, searchedTerms, searchTasks, toggleIs } from "../../ts/utils/TaskSearch";

function task(id: string, text: string, parent?: string, more: { [option: string]: string } = {}): LocalNote {
  return { id, text, info: { options: { rank: id, ...(parent ? { parent } : {}), ...more } } } as unknown as LocalNote;
}

const tree = taskTree([
  task("a", "Groceries\nfor the week"),
  task("a1", "Oat milk", "a"),
  task("a2", "Crème brûlée\nneeds milk and eggs", "a", { starred: "true" }),
  task("a3", "Buttermilk", "a"),
  task("a4", "Bread", "a", { done: "2026-01-01T00:00:00Z" }),
  task("a5", "Milk", "a", { done: "2026-01-02T00:00:00Z" }),
  task("b", "Work"),
  task("b1", "Call the milkman", "b"),
  task("b2", "Report", "b", { done: "2026-01-03T00:00:00Z", starred: "true" }),
]);

/** What's found, by ID, in order. */
const found = (query: string) => searchTasks(tree, parseTaskQuery(query), new SearchIndex()).map(({ node }) => node.id).join(" ");

describe("searchTasks", () => {
  test("open tasks first, those named so before those whose text has it", () => {
    expect(found("milk")).toBe("a1 b1 a3 a2 a5");
    expect(found("mil")).toBe("a1 b1 a3 a2 a5");
    expect(found("gro")).toBe("a");
  });

  test("every word, in any order, whatever the case and accents; or a phrase", () => {
    expect(found("BRULEE creme")).toBe("a2");
    expect(found("milk oat")).toBe("a1");
    expect(found("\"milk oat\"")).toBe("");
    expect(found("\"milk and")).toBe("a2");
  });

  test("a word can be in a name above, not all of them", () => {
    expect(found("groceries milk")).toBe("a1 a3 a2 a5");
    expect(found("work milk")).toBe("b1");
    expect(found("groceries")).toBe("a");
    expect(found("groceries is:open")).toBe("a");
    expect(searchTasks(tree, parseTaskQuery("oat"), new SearchIndex())[0].path).toEqual(["Groceries"]);
  });

  test("without a word, either of two", () => {
    expect(found("milk -groceries")).toBe("b1");
    expect(found("milk -\"oat milk\" -in:work")).toBe("a3 a2 a5");
    expect(found("oat OR bread")).toBe("a1 a4");
    expect(found("bread OR report is:starred")).toBe("b2");
    expect(found("oat or bread")).toBe("");
  });

  test("open, done, starred, under a task", () => {
    expect(found("is:done")).toBe("b2 a5 a4");
    expect(found("is:starred is:open")).toBe("a2");
    expect(found("IS:Starred -is:done")).toBe("a2");
    expect(found("in:groc is:done")).toBe("a5 a4");
    expect(found("in:\"groceries\" milk OR bread")).toBe("a1 a3 a2 a5 a4");
    expect(found("oat OR is:starred")).toBe("a1 a2 b2");
  });

  test("what's being typed doesn't count yet", () => {
    for (const typed of ["", " ", "-", "in:", "-is:", "\"", "OR", "in:\""]) expect(parseTaskQuery(typed)).toEqual([]);
    expect(found("oat OR")).toBe("a1");
    expect(found("oat in:")).toBe("a1");
    expect(found("is:nothing")).toBe("");
  });

  test("the words to mark", () => {
    expect(searchedTerms(parseTaskQuery("Oat milk -bread in:work is:done OR oat \"a b\""))).toEqual(["oat", "milk", "a b"]);
  });

  test("the filters' buttons write what could be typed", () => {
    expect(toggleIs("", "done")).toBe("is:done ");
    expect(toggleIs("milk is:done oat", "open")).toBe("milk oat is:open ");
    expect(toggleIs("milk is:open", "open")).toBe("milk");
    expect(toggleIs("is:open ", "starred")).toBe("is:open is:starred ");
    expect(hasIs(parseTaskQuery("a is:done"), "done")).toBe(true);
    expect(hasIs(parseTaskQuery("a -is:done"), "done")).toBe(false);
  });
});
