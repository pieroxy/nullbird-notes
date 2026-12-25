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
 * The first line, like the server's NoteInfo.title: blank, the title is empty. The next non-blank
 * one as an excerpt. Merge marks aren't lines of the note's. Each cut where an image's data starts
 * (see beforeImageData). Only those lines are read: a note with images is megabytes long, and the
 * list shows it often.
 */
export function titleAndExcerpt(text: string): { title: string; excerpt: string } {
  let title: string | undefined;
  let excerpt = "";
  for (let at = 0; at <= text.length;) {
    const nl = text.indexOf("\n", at);
    const end = nl < 0 ? text.length : nl;
    const line = text.slice(at, end);
    if (!isMergeMark(line)) {
      if (title === undefined) {
        title = beforeImageData(line).trim();
      } else if (line.trim()) {
        excerpt = beforeImageData(line).trim();
        break;
      }
    }
    at = end + 1;
  }
  return { title: (title ?? "").slice(0, 100), excerpt: excerpt.slice(0, 120) };
}

/**
 * A plain-text note's title, its first line (cut where an image's data starts, see
 * beforeImageData), and what comes after it, blank lines before aside.
 */
export function titleAndRest(text: string): { title: string; rest: string } {
  const nl = text.indexOf("\n");
  return {
    title: beforeImageData(text.slice(0, nl < 0 ? text.length : nl)).trim(),
    rest: nl < 0 ? "" : text.slice(nl + 1).replace(/^(?:[ \t]*\n)+/, ""),
  };
}
