import m from "mithril";
import { AbstractPage } from "../../../../common/ts/components/pages/AbstractPage";
import { TOUCH } from "../../../../common/ts/editor/Emoji";
import { cutAtMatches, findMatches, fold, SearchIndex, snippet, Snippet } from "../../../../common/ts/utils/Search";
import { Tasks } from "../../sync/Tasks";
import { SEARCH_ROUTE } from "../../utils/navigation/TaskRoute";
import { searchField, searchState, SHOWN } from "../../utils/SearchState";
import { FoundTask, hasIs, Is, parseTaskQuery, searchedTerms, searchTasks, TaskQuery, toggleIs } from "../../utils/TaskSearch";
import { count, taskName } from "../../utils/TaskText";
import { TaskRow } from "../TaskRow";
import { toggleTask } from "../toggleTask";
import { frame, openTasks } from "./TasksFrame";

const FILTERS: { is: Is; label: string }[] = [{ is: "open", label: "Open" }, { is: "done", label: "Done" }, { is: "starred", label: "Starred" }];

const SYNTAX: [string, string][] = [
  ["oat milk", "Both words, in the task or the names of those above it"],
  ["\"oat milk\"", "These words together"],
  ["milk OR bread", "Either"],
  ["-milk", "Without it"],
  ["in:groceries", "Under a task with this name, at any level"],
  ["is:open", "Or is:done, is:starred"],
];

/** Every task that matches what's typed, at any level, as it's typed. */
export class SearchPage extends AbstractPage {
  private readonly index = new SearchIndex();

  oninit() {
    openTasks();
  }

  getPageTitle(): string {
    return "Search";
  }

  render(): m.Children {
    return frame({ title: "Search", scrollKey: "search" }, (tasks) => this.content(tasks));
  }

  private content(tasks: Tasks): m.Children {
    const state = searchState();
    const query = parseTaskQuery(state.query);
    return m(".searchpage", { onkeydown: moveFocus }, [
      m(".searchhead", [
        m("input.tasksearch", {
          type: "search", placeholder: "Search tasks…", "aria-label": "Search tasks (Ctrl+K)", autocomplete: "off", enterkeyhint: "search",
          value: state.query, oninput: (e: InputEvent) => search((e.target as HTMLInputElement).value),
          oncreate: ({ dom }: m.VnodeDOM) => {
            // Back from a task it found, a phone's keyboard stays down.
            if (!state.focus && state.query) return;
            state.focus = false;
            (dom as HTMLInputElement).focus();
            (dom as HTMLInputElement).select();
          },
          onkeydown: (e: KeyboardEvent) => {
            if (e.isComposing) return;
            if (e.key === "Escape") search("");
            if (e.key !== "Enter") return;
            e.preventDefault();
            // Its keyboard hides what was found.
            if (matchMedia(TOUCH).matches) return (e.target as HTMLElement).blur();
            // What was typed last may not be drawn yet.
            m.redraw.sync();
            foundLinks()[0]?.click();
          },
        }),
        m(".searchfilters", FILTERS.map(({ is, label }) => {
          const on = hasIs(query, is);
          return m("button.searchfilter", {
            type: "button", class: on ? "on" : "", "aria-pressed": String(on),
            onclick: () => {
              search(toggleIs(state.query, is));
              if (!matchMedia(TOUCH).matches) searchField()?.focus();
            },
          }, label);
        })),
      ]),
      query.length === 0 ? syntax() : this.found(tasks, query, state.shown),
    ]);
  }

  private found(tasks: Tasks, query: TaskQuery, shown: number): m.Children {
    const found = searchTasks(tasks.tree(), query, this.index);
    const terms = searchedTerms(query);
    return [
      m("p.searchcount", { role: "status" }, found.length === 0 ? "No task matches." : count(found.length, "task")),
      m("ul.tasks", found.slice(0, shown).map((each) => this.row(tasks, each, terms))),
      found.length > shown ? m("button.secondary", { type: "button", onclick: () => (searchState().shown += SHOWN) }, "Show more") : null,
    ];
  }

  private row(tasks: Tasks, { node, path }: FoundTask, terms: string[]): m.Children {
    const { id, task: { text } } = node;
    const excerpt = snippet(this.index.blanked(id, text), this.index.get(id, text), terms);
    return m(TaskRow, {
      key: id, node, from: SEARCH_ROUTE, onToggle: (toggled) => void toggleTask(tasks, toggled),
      name: marked(cut(taskName(node), terms)),
      details: [
        excerpt ? m("span.taskexcerpt", marked(excerpt)) : null,
        path.length > 0 ? m("span.taskpath", marked(cut(path.join(" › "), terms))) : null,
      ],
    });
  }
}

/** From the top again: another search finds others. */
function search(query: string) {
  const state = searchState();
  if (state.query === query) return;
  state.query = query;
  state.shown = SHOWN;
  const scrolled = searchField()?.closest(".taskscontent");
  if (scrolled) scrolled.scrollTop = 0;
}

function cut(text: string, terms: string[]): Snippet {
  return cutAtMatches(text, 0, findMatches(fold(text), terms)).map((piece) => ({ text: piece.text, match: piece.match >= 0 }));
}

function marked(pieces: Snippet): m.Children {
  return pieces.map((piece) => (piece.match ? m("mark", piece.text) : piece.text));
}

function foundLinks(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>(".searchpage .tasklink")];
}

/** Up and Down, from the field to the tasks found, and back. */
function moveFocus(e: KeyboardEvent) {
  if ((e.key !== "ArrowDown" && e.key !== "ArrowUp") || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.isComposing) return;
  const field = searchField();
  const links = foundLinks();
  const row = (e.target as Element).closest(".taskrow");
  if (!row && e.target !== field) return;
  const at = links.findIndex((link) => row?.contains(link));
  const next = at + (e.key === "ArrowDown" ? 1 : -1);
  if (next < -1 || next >= links.length) return;
  e.preventDefault();
  (next < 0 ? field : links[next])?.focus();
}

function syntax(): m.Children {
  return m("dl.searchsyntax", SYNTAX.map(([typed, found]) => [m("dt", m("code", typed)), m("dd", found)]));
}
