/** A task read from a pasted list, and those under it. */
export interface ListedTask {
  text: string;
  done: boolean;
  children: ListedTask[];
}

const HEADING = /^(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?$/;
/** Those of Markdown, and what a list copied from a page often has. */
const BULLET = /^(?:[-*+•◦▪‣]|\d{1,9}[.)])(?:[ \t]+|$)/;
const CHECKBOX = /^\[([ xX])\](?:[ \t]+|$)/;
/** A line across the page, or under a title. */
const RULE = /^(?:([-*_])(?:[ \t]*\1){2,}|={3,})$/;
const FENCE = /^(`{3,}|~{3,})/;
/** A list less indented than this under an item is the same list: as in Markdown. */
const NESTED = 2;
const TAB = 4;

/** An item later lines can be under: headings are over any item. */
interface Open {
  task: ListedTask;
  indent: number;
  /** The columns before its text: those its next lines lose. */
  textAt: number;
}

/**
 * The tasks a text lists, one per line: Markdown's lists and headings, or plain lines. What's more
 * indented, or after a heading, goes under it. An indented line with no bullet, and a block of code,
 * are more of the text of the task above.
 */
export function parseTaskList(text: string): ListedTask[] {
  const top: ListedTask[] = [];
  const headings: { task: ListedTask; level: number }[] = [];
  let items: Open[] = [];
  let fence: string | undefined;
  let blanks = 0;

  const add = (added: string, done: boolean) => {
    const task: ListedTask = { text: added, done, children: [] };
    const above = items.at(-1)?.task ?? headings.at(-1)?.task;
    (above?.children ?? top).push(task);
    return task;
  };
  const addLine = ({ task, textAt }: Open, line: string, indent: number) => {
    task.text += "\n".repeat(blanks + 1) + " ".repeat(Math.max(0, indent - textAt)) + line;
  };

  for (const raw of text.split(/\r\n|\r|\n/)) {
    const line = raw.trim();
    if (!line) {
      blanks++;
      continue;
    }
    const indent = columns(raw.slice(0, raw.length - raw.trimStart().length));
    const last = items.at(-1);
    const opening = FENCE.exec(line)?.[1];
    if (last && (fence !== undefined || opening)) {
      addLine(last, line, indent);
      if (fence === undefined) fence = opening;
      else if (line.startsWith(fence) && !line.replaceAll(fence[0], "")) fence = undefined;
      blanks = 0;
      continue;
    }
    const heading = HEADING.exec(line);
    const bullet = BULLET.exec(line)?.[0] ?? "";
    const checkbox = CHECKBOX.exec(line.slice(bullet.length));
    if (RULE.test(line)) {
      // Nothing to do in it.
    } else if (heading?.[2] && indent < NESTED) {
      const level = heading[1].length;
      items = [];
      while (headings.length > 0 && headings.at(-1)!.level >= level) headings.pop();
      headings.push({ task: add(heading[2], false), level });
    } else {
      while (items.length > 0 && indent < items.at(-1)!.indent + NESTED) items.pop();
      const above = items.at(-1);
      const listed = line.slice(bullet.length + (checkbox?.[0].length ?? 0));
      if (above && !bullet && !checkbox) addLine(above, line, indent);
      else if (listed) items.push({ task: add(listed, !!checkbox && checkbox[1] !== " "), indent, textAt: indent + bullet.length });
      if (opening) fence = opening;
    }
    blanks = 0;
  }
  return top;
}

/** How many there are, at any level. */
export function countListed(tasks: ListedTask[]): number {
  return tasks.reduce((n, { children }) => n + 1 + countListed(children), 0);
}

/** The width of some indentation. */
function columns(space: string): number {
  let width = 0;
  for (const c of space) width += c === "\t" ? TAB - (width % TAB) : 1;
  return width;
}
