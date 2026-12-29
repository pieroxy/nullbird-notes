import m from "mithril";

/** A task's due date: {@code 2026-12-30}, or with a time, {@code 2026-12-30T09:00}, in local time (see TaskTree's DUE). */
const DUE_PATTERN = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/;

export function isDue(value: string): boolean {
  return DUE_PATTERN.test(value) && !isNaN(dueDate(value).getTime());
}

/** Its day, and its time if it has one. */
export function dueParts(due: string): { date: string; time?: string } {
  return { date: due.slice(0, 10), time: due.length > 10 ? due.slice(11) : undefined };
}

/** The local day of {@code now}, as a due date has it. */
export function localDay(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return now.getFullYear() + "-" + pad(now.getMonth() + 1) + "-" + pad(now.getDate());
}

/** A day with no time is overdue the next day; one with a time, from that time. */
export function isOverdue(due: string, now: Date): boolean {
  const { date, time } = dueParts(due);
  return time === undefined ? date < localDay(now) : dueDate(due).getTime() <= now.getTime();
}

/** Due today or before. */
export function isDueBy(due: string, now: Date): boolean {
  return dueParts(due).date <= localDay(now);
}

/** "Today", "Tomorrow", "Yesterday", the day with its weekday this year, with its year otherwise; then its time, if any. */
export function shortDue(due: string, now: Date): string {
  const { date, time } = dueParts(due);
  const day = dueDate(date);
  const days = Math.round((day.getTime() - dueDate(localDay(now)).getTime()) / (24 * 3600 * 1000));
  const named = days === 0 ? "Today" : days === 1 ? "Tomorrow" : days === -1 ? "Yesterday"
    : day.toLocaleDateString(undefined, day.getFullYear() === now.getFullYear()
      ? { weekday: "short", day: "numeric", month: "short" } : { day: "numeric", month: "short", year: "numeric" });
  return time === undefined ? named : named + " " + dueDate(due).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

/** Before those of the same day without a time. */
export function compareDue(a: string, b: string): number {
  const key = (due: string) => (due.length > 10 ? due : due + "T~");
  return key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0;
}

/** At local midnight, or at that time: as the local clock has it. */
function dueDate(due: string): Date {
  const [year, month, day] = due.slice(0, 10).split("-").map(Number);
  const [hours, minutes] = due.length > 10 ? due.slice(11).split(":").map(Number) : [0, 0];
  const date = new Date(year, month - 1, day, hours, minutes);
  // Not 2026-02-30, which Date takes for March 2nd.
  return date.getDate() === day && date.getMonth() === month - 1 && hours < 24 && minutes < 60 ? date : new Date(NaN);
}

let clock: number | undefined;

/** Redraws at each minute: what's due today, and what's overdue, changes with the time. */
export function startDueClock() {
  if (clock !== undefined) return;
  const tick = () => {
    clock = window.setTimeout(() => {
      if (document.visibilityState === "visible") m.redraw();
      tick();
    }, 60_000 - (Date.now() % 60_000));
  };
  tick();
  // Back on a page left hidden for a while, a phone's.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") m.redraw();
  });
}
