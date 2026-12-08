import { beforeImageData } from "./ImageData";
import { isMergeMark } from "./MergeMarks";

/** Today: the time. This year: day and month. Otherwise: the full date. */
export function shortDate(millis: number, now: number = Date.now()): string {
  const date = new Date(millis);
  const today = new Date(now);
  if (date.toDateString() === today.toDateString()) return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  if (date.getFullYear() === today.getFullYear()) return date.toLocaleDateString([], { day: "numeric", month: "short" });
  return date.toLocaleDateString();
}

export function time(millis: number): string {
  return new Date(millis).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

/**
 * The first non-blank line, like the server's NoteInfo.title; the next one as an excerpt. Merge
 * marks aren't lines of the note's. Each cut where an image's data starts (see beforeImageData).
 * Only those two lines are read: a note with images is megabytes long, and the list shows it often.
 */
export function titleAndExcerpt(text: string): { title: string; excerpt: string } {
  const lines: string[] = [];
  for (let at = 0; at <= text.length && lines.length < 2;) {
    const nl = text.indexOf("\n", at);
    const end = nl < 0 ? text.length : nl;
    const line = text.slice(at, end);
    if (line.trim() && !isMergeMark(line)) lines.push(beforeImageData(line).trim());
    at = end + 1;
  }
  return { title: (lines[0] ?? "").slice(0, 100), excerpt: (lines[1] ?? "").slice(0, 120) };
}

/**
 * A plain-text note's title, its first non-blank line (cut where an image's data starts, see
 * beforeImageData), and what comes after it, blank lines before aside.
 */
export function titleAndRest(text: string): { title: string; rest: string } {
  const first = /\S/.exec(text);
  if (!first) return { title: "", rest: "" };
  const nl = text.indexOf("\n", first.index);
  return {
    title: beforeImageData(text.slice(first.index, nl < 0 ? text.length : nl)).trim(),
    rest: nl < 0 ? "" : text.slice(nl + 1).replace(/^(?:[ \t]*\n)+/, ""),
  };
}
