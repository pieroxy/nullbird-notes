import { countListed, ListedTask, parseTaskList } from "../../ts/utils/TaskList";

/** "Food(Milk+ Eggs)": Milk, done, and Eggs under Food. */
function read(...lines: string[]): string {
  const show = (tasks: ListedTask[]): string => tasks
    .map((t) => t.text + (t.done ? "+" : "") + (t.children.length ? "(" + show(t.children) + ")" : "")).join(" ");
  return show(parseTaskList(lines.join("\n")));
}

describe("parseTaskList", () => {
  test("a Markdown list, its boxes and levels", () => {
    expect(read("- [ ] Groceries", "  - [ ] Milk", "  - [x] Bread", "- [ ] Plumber")).toBe("Groceries(Milk Bread+) Plumber");
    expect(read("* A", "\t* B", "\t\t* C", "* D", "", "+ E")).toBe("A(B(C)) D E");
    expect(read("1. A", "   - B", "2) C", "10. D")).toBe("A(B) C D");
    expect(countListed(parseTaskList("- A\n  - B\n    - C\n- D"))).toBe(4);
  });

  test("indented as a whole, or unevenly", () => {
    expect(read("    - A", "      - B", "    - C")).toBe("A(B) C");
    expect(read("- A", "    - B", "  - C", " - D")).toBe("A(B C) D");
  });

  test("plain lines, with the end of lines of any system", () => {
    expect(read("Milk", "", "Eggs", "2.5 kg of flour", "-5 °C", "#tag")).toBe("Milk Eggs 2.5 kg of flour -5 °C #tag");
    expect(parseTaskList("A\r\nB\rC\n").map((t) => t.text)).toEqual(["A", "B", "C"]);
    expect(read("• A", "◦\tB", "[x] C", "[x](https://a.b)")).toBe("A B C+ [x](https://a.b)");
  });

  test("headings are over what follows", () => {
    expect(read("- Z", "# Shop", "## Fruit ##", "- Pear", "  - Ripe", "- Fig", "## Bread", "White", "# Bills")).toBe("Z Shop(Fruit(Pear(Ripe) Fig) Bread(White)) Bills");
  });

  test("an indented line with no bullet is more of the text above", () => {
    expect(read("- [ ] A", "  more", "", "    code", "  - B", "- C")).toBe("A\nmore\n\n  code(B) C");
    expect(read("- A", "  - B", "  of A", "- C")).toBe("A\nof A(B) C");
  });

  test("a block of code stays whole", () => {
    expect(read("- A", "  ```sh", "  - x", "", "  # y", "  ```", "- B")).toBe("A\n```sh\n- x\n\n# y\n``` B");
    expect(read("```", "- x", "```")).toBe("```\n- x\n```");
  });

  test("nothing in lines across the page and empty items", () => {
    expect(read("Title", "=====", "- A", "- [ ] ", "-", "* * *", "---", "- **B** [c](d)")).toBe("Title A **B** [c](d)");
    expect(read("", "---", "- ")).toBe("");
  });
});
