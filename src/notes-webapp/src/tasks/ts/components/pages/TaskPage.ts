import m from "mithril";
import { icon, iconButton } from "../../../../common/ts/components/Icons";
import { AbstractPage } from "../../../../common/ts/components/pages/AbstractPage";
import { ask, notify } from "../../../../common/ts/components/Toasts";
import { ContentEditor, InsertCommand } from "../../../../common/ts/editor/ContentEditor";
import { emojiHelperShown, TOUCH } from "../../../../common/ts/editor/Emoji";
import { EmojiPicker } from "../../../../common/ts/editor/EmojiPicker";
import { Formatting, formatToggle } from "../../../../common/ts/editor/FormatToggle";
import { toggledTask } from "../../../../common/ts/editor/MarkdownTree";
import { MarkdownView } from "../../../../common/ts/editor/MarkdownView";
import { removedMergeMark } from "../../../../common/ts/editor/MergeMarks";
import { optionsOf } from "../../../../common/ts/sync/Metadata";
import { Endpoints } from "../../../../common/ts/utils/navigation/Endpoints";
import { session } from "../../sync/Session";
import { Tasks } from "../../sync/Tasks";
import {
  COUNT, COUNT_DEEP, COUNT_STYLES, DURATION, DURATIONS, EFFORT, EFFORTS, governingTemplate, HIDE_COUNT, isFolder, Kind, SECTIONS, isEffort, measures, CountStyle, descendants, hasButton, isList, ListButton, listButtons, ROOT, SHOW_CLEAR, SHOW_HIDE, SHOW_REOPEN, TaskNode,
  templateOf, TemplateValues, WHEN_DONE, WhenDone,
} from "../../sync/TaskTree";
import { dueParts, isDue } from "../../utils/Due";
import { formatDuration, formatEffort, parseDuration } from "../../utils/Measures";
import { loadFoldedSections, saveFoldedSections } from "../../utils/FoldedSections";
import { loadHiddenDone, saveHiddenDone } from "../../utils/HiddenDone";
import { MoveTarget, moveTargets } from "../../utils/MoveTargets";
import { goTo, goUp, openedFrom, TaskMode, taskPath } from "../../utils/navigation/TaskRoute";
import { countListed, parseTaskList } from "../../utils/TaskList";
import { changed, count, taskName } from "../../utils/TaskText";
import { AddField } from "../AddField";
import { MoveDialog } from "../MoveDialog";
import { OrderedTasks } from "../OrderedTasks";
import { ApplyTemplateDialog } from "../ApplyTemplateDialog";
import { DraftInput } from "../DraftInput";
import { COUNT_LABELS } from "../TaskCount";
import { TaskMailSection } from "../TaskMailSection";
import { taskMeasures } from "../TaskMeasures";
import { TaskRow, uncheckable } from "../TaskRow";
import { toggleTask } from "../toggleTask";
import { frame, notifyDeleted, openedTasks, openTasks } from "./TasksFrame";

export interface TaskPageAttrs {
  /** None: the top level. */
  id?: string;
  mode?: TaskMode;
}

const WHEN_DONE_CHOICES: { value: WhenDone; label: string }[] = [
  { value: undefined, label: "Leave it in place" },
  { value: "move", label: "Move it to Done" },
  { value: "expire", label: "Move it to Done, delete it after a day" },
  { value: "delete", label: "Delete it" },
];

const KINDS: { kind: Kind; label: string }[] = [
  { kind: "task", label: "Task" },
  { kind: "list", label: "List: meant to have subtasks" },
  { kind: "folder", label: "Can't be completed: folder, reference, note…" },
];

const BUTTON_NAMES: { [button in ListButton]: string } = {
  [SHOW_HIDE]: "Hide done",
  [SHOW_REOPEN]: "Reopen all",
  [SHOW_CLEAR]: "Clear done",
};

/**
 * Every page of tasks, the same at any level. A task with others under it shows them, as the top
 * level does. One with none shows what can be edited, as does any task in "edit" mode. "text" is
 * the editor of its text. One page for all: from one to the other, what's being typed stays.
 */
export class TaskPage extends AbstractPage<TaskPageAttrs> {
  private id?: string;
  private mode?: TaskMode;
  /** Whether the task shows those under it: decided when it opens, so that clearing them all doesn't turn the page into another. */
  private listing?: boolean;
  /** Whether one was added since the page opened: the field keeps the focus, on a page made anew too. */
  private added = false;
  private moving = false;
  /** The task whose template is being applied: {@link ROOT} for the home page's. */
  private applying?: string;
  /** The tasks that hide the done ones under them, on this device. */
  private readonly hiddenDone = loadHiddenDone();
  /** The sections folded, on this device. */
  private readonly folded = loadFoldedSections();
  /** The section whose add field is open. */
  private addingIn?: string;
  /** The text's editor, shown before its route is there: iOS brings its keyboard up only for a field focused during the tap. */
  private openingText = false;
  private openAt?: number;
  private readonly formatting = new Formatting();
  private insertCommand?: InsertCommand;
  /** What Escape leaves: the text's editor. */
  private closeText?: () => void;
  private readonly onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || e.defaultPrevented || e.isComposing || !this.closeText) return;
    // Theirs first.
    if (document.querySelector(".imageviewer, .dropdownpanel")) return;
    this.closeText();
  };

  oninit({ attrs }: m.Vnode<TaskPageAttrs>) {
    this.id = attrs.id;
    this.mode = attrs.mode;
    openTasks();
  }

  oncreate() {
    document.addEventListener("keydown", this.onKeyDown);
  }

  onremove() {
    document.removeEventListener("keydown", this.onKeyDown);
  }

  onbeforeupdate({ attrs }: m.Vnode<TaskPageAttrs>) {
    if (attrs.id !== this.id) {
      this.id = attrs.id;
      this.listing = undefined;
      this.added = false;
      this.moving = false;
      this.openingText = false;
    }
    // Left for another mode: back from it, a phone's keyboard stays down.
    if (attrs.mode !== this.mode && attrs.mode !== undefined) this.added = false;
    this.mode = attrs.mode;
    // Its route is there, or Back was faster.
    if (attrs.mode === "text" || !location.hash.endsWith("/text")) this.openingText = false;
    if (attrs.mode !== "text" && !this.openingText) this.openAt = undefined;
  }

  getPageTitle({ attrs }: m.Vnode<TaskPageAttrs>): string {
    const node = openedTasks()?.tree().byId.get(attrs.id ?? "");
    return node ? (node.icon ? node.icon + " " : "") + taskName(node) : "Tasks";
  }

  /** Always both, for mithril to keep the page when it changes: the field being typed in with it. */
  render({ attrs }: m.Vnode<TaskPageAttrs>): m.Children {
    const tasks = openedTasks();
    const node = tasks?.tree().byId.get(attrs.id ?? "");
    return [
      this.page(attrs, tasks, node),
      this.moving && tasks && node ? this.moveDialog(tasks, node) : null,
      this.applying && tasks ? m(ApplyTemplateDialog, { tasks, motherId: this.applying, onClose: () => (this.applying = undefined) }) : null,
    ];
  }

  private page(attrs: TaskPageAttrs, tasks: Tasks | undefined, node: TaskNode | undefined): m.Children {
    this.closeText = undefined;
    if (attrs.id === undefined || attrs.id === ROOT) {
      if (attrs.mode === undefined) return frame({ title: "Tasks", buttons: settingsLink(ROOT, "Settings of this list") }, (opened) => this.list(opened));
      if (attrs.mode === "template") return this.templatePage(ROOT, taskPath(ROOT, "edit"), "Settings");
      return frame({ back: back(Endpoints.HOME, "Tasks"), scrollKey: ROOT }, homeSettings);
    }
    if (!tasks || !node) return frame({ back: back(Endpoints.HOME, "Tasks") }, missing);
    if (attrs.mode === "template") return this.templatePage(node.id, taskPath(node.id, "edit"), taskName(node));
    this.listing ??= isList(node);
    if (attrs.mode === "text" || this.openingText) return this.textEditor(tasks, node);
    const above = node.parent ? taskName(node.parent) : "Tasks";
    const abovePath = taskPath(node.parent?.id);
    if (!this.listing || attrs.mode === "edit") {
      const fromList = this.listing && attrs.mode === "edit";
      return frame({
        back: fromList ? back(taskPath(node.id), taskName(node)) : back(abovePath, above),
        scrollKey: node.id + (fromList ? "/edit" : ""), buttons: starButton(tasks, node),
      }, () => this.edit(tasks, node, attrs.mode));
    }
    return frame({
      back: back(abovePath, above), title: (node.icon ? node.icon + " " : "") + taskName(node), scrollKey: node.id,
      buttons: [starButton(tasks, node), settingsLink(node.id, "Edit the task")],
    }, () => this.list(tasks, node.id));
  }

  /** The tasks under {@code id}, or of the top level, and a field to add some; then those done, last done first, where they're shown apart. */
  private list(tasks: Tasks, id?: string): m.Children {
    const { node, children: nodes } = tasks.list(id);
    const hiding = !!node && hasButton(node, SHOW_HIDE) && this.hiddenDone.has(node.id);
    const ordered = tasks.ordered(id, hiding);
    const shown = new Set(ordered.map((task) => task.id));
    const apart = hiding ? [] : nodes.filter((task) => !shown.has(task.id)).sort((a, b) => (a.done! < b.done! ? 1 : -1));
    const buttons = node ? this.doneButtons(tasks, node, hiding) : null;
    const from = taskPath(id);
    const onToggle = (task: TaskNode) => void toggleTask(tasks, task);
    return [
      m(".above", [
        id === undefined && nodes.length === 0 ? m(".pagemessage", "No tasks yet: add your first one below.") : null,
        // Another page's, another list: what's under a finger there isn't what was here.
        node?.sections ? this.sectioned(tasks, id, ordered, from, onToggle, hiding)
          : [m(OrderedTasks, { key: id ?? "", nodes: ordered, from, onToggle, onMove: (task, index) => tasks.reorder(task.id, index, hiding) })],
      ]),
      this.addField(tasks, id, "Add a task"),
      apart.length > 0 ? m("section.donetasks", [
        m(".donehead", [
          m("h2", "Done (" + apart.length + ")"),
          buttons,
        ]),
        m("ul.tasks", apart.map((row) => m(TaskRow, { key: row.id, node: row, from, onToggle }))),
      ]) : buttons,
    ];
  }

  /**
   * The tasks of a list of sections, in its order: each list a section, its tasks under its heading;
   * those between them, in their place. Each moved among those it's shown with.
   */
  private sectioned(tasks: Tasks, id: string | undefined, ordered: TaskNode[], from: string, onToggle: (task: TaskNode) => void, hiding: boolean): m.Children {
    const out: m.Children[] = [];
    let run: TaskNode[] = [];
    let start = 0;
    const flush = () => {
      if (run.length === 0) return;
      const at = start;
      out.push(m(OrderedTasks, { key: (id ?? "") + "/" + run[0].id, nodes: run, from, onToggle, onMove: (task, index) => tasks.reorder(task.id, at + index, hiding) }));
      run = [];
    };
    ordered.forEach((task, i) => {
      if (!isList(task)) {
        if (run.length === 0) start = i;
        run.push(task);
        return;
      }
      flush();
      out.push(this.section(tasks, task, from, onToggle));
    });
    flush();
    return out;
  }

  /** A list as a section: its heading, then its tasks, unless folded, and those done where they're shown apart. */
  private section(tasks: Tasks, list: TaskNode, from: string, onToggle: (task: TaskNode) => void): m.Children {
    const name = taskName(list);
    const folded = this.folded.has(list.id);
    const hiding = hasButton(list, SHOW_HIDE) && this.hiddenDone.has(list.id);
    const ordered = tasks.ordered(list.id, hiding);
    const shown = new Set(ordered.map((task) => task.id));
    const apart = hiding ? [] : list.children.filter((task) => !shown.has(task.id)).sort((a, b) => (a.done! < b.done! ? 1 : -1));
    const fold = () => {
      if (!this.folded.delete(list.id)) this.folded.add(list.id);
      const { byId } = tasks.tree();
      saveFoldedSections(this.folded, (each) => byId.has(each));
    };
    return m("section.tasksection", { key: "section/" + list.id }, [
      m(".sectionhead", [
        m("button.sectionfold", { type: "button", title: folded ? "Unfold" : "Fold", "aria-label": (folded ? "Unfold “" : "Fold “") + name + "”", "aria-expanded": String(!folded), onclick: fold },
          icon(folded ? "chevron-right" : "chevron-down")),
        isFolder(list) ? uncheckable(list) : m("label.taskcheck", m("input", {
          type: "checkbox", checked: list.done !== undefined, "aria-label": name,
          onclick: (e: MouseEvent) => {
            e.preventDefault();
            onToggle(list);
          },
        })),
        m("h2", m(m.route.Link, { href: taskPath(list.id), options: openedFrom(from), class: "sectionlink" + (list.done !== undefined ? " done" : "") },
          [list.icon && !isFolder(list) ? m("span.taskemoji", list.icon) : null, name])),
        taskMeasures(list, "taskmeasures"),
        iconButton("plus", "Add a task to “" + name + "”", () => {
          this.addingIn = this.addingIn === list.id ? undefined : list.id;
          if (this.addingIn) this.folded.delete(list.id);
        }, "sectionadd"),
      ]),
      folded ? null : [
        [m(OrderedTasks, { key: list.id, nodes: ordered, from, onToggle, onMove: (task, index) => tasks.reorder(task.id, index, hiding) })],
        this.addingIn === list.id ? [m(AddField, {
          key: "add/" + list.id, label: "Add to “" + name + "”", hint: "Type the task first.", focused: true,
          onAdd: (text) => void tasks.create(text, list.id),
          onPasteLines: (text) => {
            const listed = parseTaskList(text);
            if (listed.length === 0) return false;
            const ids = tasks.createAll(listed, list.id);
            notify("Added " + count(countListed(listed), "task") + ".", () => void tasks.delete(...ids));
            return true;
          },
        })] : null,
        apart.length > 0 ? m("details.sectiondone", [
          m("summary", "Done (" + apart.length + ")"),
          m("ul.tasks", apart.map((row) => m(TaskRow, { key: row.id, node: row, from, onToggle }))),
        ]) : null,
      ],
    ]);
  }

  /** What can be done with the done tasks right under {@code node}: what it says. */
  private doneButtons(tasks: Tasks, node: TaskNode, hiding: boolean): m.Children {
    const done = node.children.filter((task) => task.done !== undefined).length;
    if (done === 0) return null;
    const clearable = tasks.clearable(node.id);
    const button = (title: string, label: string, onclick: () => void) => m("button.link", { type: "button", title, onclick }, label);
    return m(".donebuttons", [
      hasButton(node, SHOW_HIDE) ? button(hiding ? "Show the tasks done" : "Hide the tasks done", (hiding ? "Show" : "Hide") + " done (" + done + ")", () => {
        if (!this.hiddenDone.delete(node.id)) this.hiddenDone.add(node.id);
        const { byId } = tasks.tree();
        saveHiddenDone(this.hiddenDone, (id) => id === ROOT || byId.has(id));
      }) : null,
      hasButton(node, SHOW_REOPEN) ? button("Untick the tasks done", "Reopen all", () => {
        const reopened = tasks.reopenAll(node.id);
        notify("Reopened " + count(reopened.count, "task") + ".", reopened.undo);
      }) : null,
      // None: they all have open tasks under them, which would go too.
      clearable.length > 0 && hasButton(node, SHOW_CLEAR) ? button("Delete the tasks done", "Clear done", () =>
        notifyDeleted("Cleared " + count(clearable.length, "task") + ".", tasks, tasks.delete(...clearable))) : null,
    ]);
  }

  /** One per task: what's typed in it doesn't follow to another. It stays, focused, when the first one added makes the page a list. */
  private addField(tasks: Tasks, id: string | undefined, label: string): m.Children {
    const added = () => {
      this.added = true;
      if (id === undefined) return;
      this.listing = true;
      const path = taskPath(id);
      if (m.route.get() !== path) m.route.set(path, null, { replace: true });
    };
    return [m(AddField, {
      key: id ?? "", label, hint: "Type the task first.", focused: this.added,
      onAdd: (text) => {
        tasks.create(text, id);
        added();
      },
      onPasteLines: (text) => {
        const listed = parseTaskList(text);
        if (listed.length === 0) return false;
        const ids = tasks.createAll(listed, id);
        notify("Added " + count(countListed(listed), "task") + ".", () => void tasks.delete(...ids));
        added();
        return true;
      },
    })];
  }

  /** The task itself: its text, which opens its editor, and what else can be done with it. */
  private edit(tasks: Tasks, node: TaskNode, mode: TaskMode | undefined): m.Children {
    const { id, task: { text } } = node;
    return [
      m(".above", [
        m(".taskview", m(MarkdownView, {
          text, monospace: false, empty: "No text yet: tap to write.", editOnClick: true,
          onToggleTask: (marker) => tasks.edit(id, changed(text, toggledTask(text, marker))),
          onRemoveMergeMark: (lineStart) => tasks.edit(id, changed(text, removedMergeMark(text, lineStart))),
          onEditAt: (pos) => {
            goTo(taskPath(id, "text"), taskPath(id, mode));
            this.openingText = true;
            this.openAt = pos;
            m.redraw.sync();
          },
        })),
        taskSettings(tasks, node),
        this.listing || isList(node) ? listSettings(tasks, node) : null,
        m(".taskactions", [
          m("button.secondary", { type: "button", onclick: () => (this.moving = true) }, "Move to…"),
          m("button.secondary.delete", { type: "button", onclick: () => deleteTask(tasks, node) }, "Delete"),
        ]),
      ]),
      node.children.length === 0 ? this.addField(tasks, id, "Add a subtask") : null,
    ];
  }

  private textEditor(tasks: Tasks, node: TaskNode): m.Children {
    const { id, task: { text } } = node;
    const close = () => goUp(taskPath(id, this.listing ? "edit" : undefined));
    this.closeText = close;
    const insert = (inserted: string, focus: boolean) => {
      this.insertCommand = { text: inserted, focus, seq: (this.insertCommand?.seq ?? 0) + 1 };
    };
    return frame({
      back: iconButton("x", "Close (Escape)", close, "back"), fullScreen: true,
      buttons: [
        emojiHelperShown("auto", matchMedia(TOUCH).matches) ? m(EmojiPicker, { onPick: insert, onClose: () => insert("", true) }) : null,
        formatToggle(this.formatting),
      ],
    }, () => m(".tasktexteditor", m(ContentEditor, {
      id, text, monospace: false, nowrap: false, markdown: true, viewing: false, openAt: this.openAt,
      onView: () => undefined,
      onEdit: (edited) => tasks.edit(id, edited),
      formatting: this.formatting.shown(),
      insertCommand: this.insertCommand,
      onImageError: (message) => notify(message),
    })));
  }

  private templatePage(id: string, above: string, aboveName: string): m.Children {
    return frame({ back: back(above, aboveName), title: id === ROOT ? "Template for new tasks" : "Template for new subtasks", scrollKey: id + "/template" },
      (tasks) => templateSettings(tasks, id, () => (this.applying = id)));
  }

  private moveDialog(tasks: Tasks, node: TaskNode): m.Children {
    const tree = tasks.tree();
    return m(MoveDialog, {
      name: taskName(node), targets: moveTargets(tree, node),
      onMove: (target: MoveTarget) => {
        const before = { parent: node.parent?.id, index: (node.parent?.children ?? tree.roots).findIndex((sibling) => sibling.id === node.id) };
        this.moving = false;
        const restore = tasks.move(node.id, target.id, Infinity);
        if (!restore) {
          notify("It can't move there any more: another device changed those tasks.");
          return;
        }
        notify(target.id === undefined ? "Moved to the top level." : "Moved under “" + target.name + "”.", () => {
          tasks.move(node.id, before.parent, before.index);
          restore();
        });
      },
      onClose: () => (this.moving = false),
    });
  }
}

function starButton(tasks: Tasks, node: TaskNode): m.Children {
  const starred = node.starred;
  return iconButton("star", starred ? "Unstar" : "Star", () => tasks.setStarred(node.id, !starred), "starbutton" + (starred ? ".starred" : ""));
}

function settingSection(title: string, content: m.Children): m.Children {
  return m("section.settingsection", [m("h2", title), content]);
}

/** What any task has, list or not. */
function taskSettings(tasks: Tasks, node: TaskNode): m.Children {
  return settingSection("Task", [
    // A folder can't be done: a date would stay due.
    isFolder(node) ? null : dueRow(tasks, node),
    iconRow(tasks, node),
    // A list's are its tasks'.
    !isList(node) && measures(node.parent, "duration") ? durationRow(tasks, node) : null,
    !isList(node) && measures(node.parent, "effort") ? effortRow(tasks, node) : null,
    m("label.taskproperty", [
      m("span", "Kind"),
      m("select", { value: node.kind, onchange: (e: Event) => tasks.setKind(node.id, (e.target as HTMLSelectElement).value as Kind) }, KINDS.map(
        ({ kind, label }) => m("option", { value: kind }, label))),
    ]),
    node.kind === "task" && isFolder(node) ? m("p.muted", "It's a folder: the template above makes tasks with subtasks folders. Make it a list to complete it.") : null,
  ]);
}

/** Its due date, and time if it has one, with the browser's own pickers. */
function dueRow(tasks: Tasks, node: TaskNode): m.Children {
  const { date, time } = node.due ? dueParts(node.due) : { date: "", time: undefined };
  const set = (day: string, at: string | undefined) => {
    const due = day + (at ? "T" + at.slice(0, 5) : "");
    if (day === "") tasks.setDue(node.id, undefined);
    else if (isDue(due)) tasks.setDue(node.id, due);
  };
  const value = (e: Event) => (e.target as HTMLInputElement).value;
  return m(".taskproperty", [
    m("label", { for: "taskdue" }, "Due"),
    m(".propertyinputs", [
      m("input#taskdue", { type: "date", value: date, onchange: (e: Event) => set(value(e), time) }),
      date ? m("input", { type: "time", value: time ?? "", "aria-label": "Due time (optional)", onchange: (e: Event) => set(date, value(e)) }) : null,
      date ? iconButton("x", "Remove the due date", () => set("", undefined)) : null,
    ]),
  ]);
}

/** How long it takes, as typed: "1h30", "45m"; cleared, none. */
function durationRow(tasks: Tasks, node: TaskNode): m.Children {
  return m(".taskproperty", [
    m("label", { for: "taskduration" }, "Duration"),
    m(".propertyinputs", m(DraftInput, {
      id: "taskduration", inputmode: "text", placeholder: "1h30, 45m",
      value: node.duration !== undefined ? formatDuration(node.duration) : "",
      onCommit: (typed) => {
        const minutes = parseDuration(typed);
        if (typed !== "" && minutes === undefined) return "Type a duration as 1h30, 45m or 2h.";
        tasks.setSetting(node.id, DURATION, minutes === undefined ? undefined : String(minutes));
        return undefined;
      },
    })),
  ]);
}

function effortRow(tasks: Tasks, node: TaskNode): m.Children {
  return m(".taskproperty", [
    m("label", { for: "taskeffort" }, "Effort"),
    m(".propertyinputs", m(DraftInput, {
      id: "taskeffort", inputmode: "decimal", placeholder: "3, 0.5",
      value: node.effort !== undefined ? formatEffort(node.effort) : "",
      onCommit: (typed) => {
        const effort = typed.replace(",", ".");
        if (effort !== "" && !isEffort(effort)) return "Type an effort as a number above 0, with up to two decimals.";
        tasks.setSetting(node.id, EFFORT, effort === "" ? undefined : effort);
        return undefined;
      },
    })),
  ]);
}

/** The emoji before its name. */
function iconRow(tasks: Tasks, node: TaskNode): m.Children {
  return m(".taskproperty", [
    m("span", "Icon"),
    m(".propertyinputs", [
      node.icon ? m("span.taskiconshown", node.icon) : null,
      m(EmojiPicker, {
        label: node.icon ? "Change the icon" : "Choose an icon", single: true,
        onPick: (emoji: string) => tasks.setIcon(node.id, emoji), onClose: () => undefined,
      }),
      node.icon ? iconButton("x", "Remove the icon", () => tasks.setIcon(node.id, undefined)) : null,
    ]),
  ]);
}

/** To what can be edited, from the page listing the tasks under {@code id}. */
function settingsLink(id: string, title: string): m.Children {
  const from = id === ROOT ? Endpoints.HOME : taskPath(id);
  return m(m.route.Link, { href: taskPath(id, "edit"), options: openedFrom(from), class: "iconlink", title, "aria-label": title }, icon("sliders-horizontal"));
}

function homeSettings(tasks: Tasks): m.Children {
  const { node } = tasks.list();
  return node ? listSettings(tasks, node) : m(".pagemessage", "The server hasn't sent this list's settings yet.");
}

/** A list's: how it shows the tasks under it, and adds some. */
function listSettings(tasks: Tasks, node: TaskNode): m.Children {
  const own: ListSettings = {
    id: node.id, values: templateOf(optionsOf(node.task)),
    set: (key, value) => tasks.setSetting(node.id, key, value),
    setWhenDone: (whenDone) => void setWhenDone(tasks, node, whenDone),
  };
  return m(".listsettings", [
    // The home page's has no line.
    node.id === ROOT ? null : displaySection(own),
    node.id === ROOT ? null : estimatesSection(own, differsFromTemplate(tasks, node)),
    completedSection(own),
    settingSection("Template", [
      m("p.muted", node.template ? "New " + itemUnder(node.id) + "s take its settings." : "New " + itemUnder(node.id) + "s take those of the template above."),
      node.template ? m(m.route.Link, { href: taskPath(node.id, "template"), options: openedFrom(taskPath(node.id, "edit")), class: "button secondary" }, "Edit the template")
        : m("button.secondary", {
          type: "button",
          onclick: () => {
            tasks.createTemplate(node.id);
            goTo(taskPath(node.id, "template"), taskPath(node.id, "edit"));
          },
        }, "Create a template for new " + itemUnder(node.id) + "s"),
    ]),
    settingSection("Mail", m(TaskMailSection, { node })),
  ]);
}

/** A list's settings: a task's own, or a template's. */
interface ListSettings {
  /** The task's, or its template's mother's. */
  id: string;
  values: TemplateValues;
  /** None: absent. */
  set: (key: string, value: string | undefined) => void;
  setWhenDone: (whenDone: WhenDone) => void;
}

function displaySection({ values, set }: ListSettings): m.Children {
  const count = COUNT_STYLES.find((style) => style === values[COUNT]) ?? "open";
  return settingSection("Display", [
    m("label.taskproperty", [
      m("span", "Show, for each"),
      m("select", {
        value: count, onchange: (e: Event) => {
          const style = (e.target as HTMLSelectElement).value as CountStyle;
          set(COUNT, style === "open" ? undefined : style);
        },
      }, COUNT_STYLES.map((style) => m("option", { value: style }, COUNT_LABELS[style]))),
    ]),
    flag("Show sublists as sections", values[SECTIONS] === "true", (on) => set(SECTIONS, on ? "true" : undefined)),
    flag("Task count", values[HIDE_COUNT] !== "true", (on) => set(HIDE_COUNT, on ? undefined : "true")),
    values[HIDE_COUNT] === "true" ? null : flag("Include sub-subtasks", values[COUNT_DEEP] === "true", (on) => set(COUNT_DEEP, on ? "true" : undefined)),
  ]);
}

/** Whether new sublists of {@code node} would get other estimates than its own, from the template they take. */
function differsFromTemplate(tasks: Tasks, node: TaskNode): boolean {
  const template = governingTemplate(tasks.tree(), node)?.values ?? {};
  const own = optionsOf(node.task);
  return [DURATIONS, EFFORTS].some((key) => own[key] !== template[key]);
}

/** @param warn whether to say the template should have them too: not when it does already. */
function estimatesSection({ values, set }: ListSettings, warn: boolean): m.Children {
  return settingSection("Estimates", [
    warn ? m("p.settingwarning", "⚠ Turn these on in the template too: sublists made without them have no estimates, and count for nothing in the sums here.") : null,
    flag("Durations", values[DURATIONS] === "true", (on) => set(DURATIONS, on ? "true" : undefined)),
    flag("Efforts", values[EFFORTS] === "true", (on) => set(EFFORTS, on ? "true" : undefined)),
  ]);
}

function completedSection({ id, values, set, setWhenDone }: ListSettings): m.Children {
  const whenDone = WHEN_DONE_CHOICES.find((choice) => choice.value === values[WHEN_DONE])?.value;
  return settingSection("Completed tasks", [
    m("label.taskproperty", [
      m("span", "When a " + itemUnder(id) + " is completed"),
      m("select", {
        value: String(WHEN_DONE_CHOICES.findIndex((choice) => choice.value === whenDone)),
        onchange: (e: Event) => setWhenDone(WHEN_DONE_CHOICES[Number((e.target as HTMLSelectElement).value)].value),
      }, WHEN_DONE_CHOICES.map((choice, i) => m("option", { value: String(i) }, choice.label))),
    ]),
    listButtons(whenDone).map((button) => flag("Show “" + BUTTON_NAMES[button] + "”", values[button] === "true", (on) => set(button, on ? "true" : undefined))),
  ]);
}

function flag(label: string, checked: boolean, onchange: (on: boolean) => void): m.Children {
  return m("label.taskflag", [m("input", { type: "checkbox", checked, onchange: (e: Event) => onchange((e.target as HTMLInputElement).checked) }), label]);
}

/** The template of {@code id}'s task ({@link ROOT}: the home page's): the settings the tasks under it take. */
function templateSettings(tasks: Tasks, id: string, onApply: () => void): m.Children {
  const tree = tasks.tree();
  const mother = id === ROOT ? tree.root : tree.byId.get(id);
  if (!mother?.template) return m(".pagemessage", id === ROOT ? "The server hasn't sent this template yet." : "This task has no template any more.");
  const settings: ListSettings = {
    id, values: mother.template,
    set: (key, value) => tasks.setTemplateValue(id, key, value),
    setWhenDone: (whenDone) => tasks.setTemplateValue(id, WHEN_DONE, whenDone),
  };
  return [
    settingSection("Rules for all tasks below", [
      m("p.muted", "They apply now, to the tasks already there too, at any level; but under a list with its own template."),
      flag("Tasks with subtasks are folders", mother.foldersRule, (on) => tasks.setFoldersRule(id, on)),
    ]),
    settingSection("Defaults for new " + itemUnder(id) + "s", m("p.muted", "Each new " + itemUnder(id) + " takes these settings, at any level, and so does "
      + "each task moved here; but under a list with its own template. Tasks already there keep theirs: “Forcefully apply” changes them.")),
    displaySection(settings),
    estimatesSection(settings, false),
    completedSection(settings),
    m(".taskactions", [
      m("button.secondary", { type: "button", onclick: onApply }, "Forcefully apply to all children"),
      id === ROOT ? null : m("button.secondary.delete", {
        type: "button",
        onclick: () => {
          tasks.removeTemplate(id);
          goUp(taskPath(id, "edit"));
        },
      }, "Remove the template"),
    ]),
  ];
}

/** To the page above, {@code name}. */
function back(path: string, name: string): m.Children {
  return m("a.back", {
    href: "#!" + path, title: "Back to " + name, "aria-label": "Back to " + name,
    onclick: (e: MouseEvent) => {
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
      e.preventDefault();
      goUp(path);
    },
  }, [icon("chevron-left"), m("span.backname", name)]);
}

/** What a task right under {@code id} is called. */
function itemUnder(id: string): string {
  return id === ROOT ? "task" : "subtask";
}

/** Those completed before go too, if they're to be deleted, or have been done for a day where they expire: only if that's fine. */
async function setWhenDone(tasks: Tasks, { id }: TaskNode, whenDone: WhenDone) {
  const expire = whenDone === "expire";
  const there = whenDone === "delete" ? tasks.clearable(id) : expire ? tasks.expired(id) : [];
  if (there.length > 0 && !await ask("This also deletes the " + count(there.length, itemUnder(id)) + (expire ? " completed more than a day ago." : " already completed."),
    { action: "Delete", danger: expire })) return;
  tasks.setWhenDone(id, whenDone);
  if (there.length === 0) return;
  const deleted = tasks.delete(...there);
  const message = "Deleted " + count(there.length, "completed " + itemUnder(id)) + ".";
  // Undone, they'd expire again at once.
  if (expire) notify(message);
  else notifyDeleted(message, tasks, deleted);
}

function deleteTask(tasks: Tasks, node: TaskNode) {
  const under = descendants(node).length;
  const deleted = tasks.delete(node.id);
  goUp(taskPath(node.parent?.id));
  notifyDeleted("Deleted “" + taskName(node) + "”" + (under > 0 ? " and " + count(under, "task") + " under it" : "") + ".", tasks, deleted);
}

function missing(): m.Children {
  return m(".pagemessage", session.engine?.status().state === "starting" ? "Loading…" : [
    m("p", "This task was deleted, or isn't on this device yet."),
    m(m.route.Link, { href: Endpoints.HOME }, "All tasks"),
  ]);
}
