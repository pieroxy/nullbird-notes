import { compareDue, isDue, isDueBy, isOverdue, shortDue } from "../../ts/utils/Due";

describe("Due", () => {
  const now = new Date(2026, 11, 30, 12, 0);

  test("a day, or a day and a time, that exist", () => {
    for (const due of ["2026-12-30", "2026-12-30T09:00", "2028-02-29"]) expect(isDue(due)).toBe(true);
    for (const due of ["2026-02-30", "2026-12-30T24:00", "2026-12-30T09:60", "2026-12-30T09:00:00", "30/12/2026", ""]) expect(isDue(due)).toBe(false);
  });

  test("overdue the next day, or from its time", () => {
    expect(isOverdue("2026-12-30", now)).toBe(false);
    expect(isOverdue("2026-12-29", now)).toBe(true);
    expect(isOverdue("2026-12-30T12:00", now)).toBe(true);
    expect(isOverdue("2026-12-30T12:01", now)).toBe(false);
  });

  test("due by today: today's at any time, and before", () => {
    expect(isDueBy("2026-12-30T23:59", now)).toBe(true);
    expect(isDueBy("2025-01-01", now)).toBe(true);
    expect(isDueBy("2026-12-31", now)).toBe(false);
  });

  test("named near today, with its weekday this year, with its year otherwise", () => {
    expect(shortDue("2026-12-30", now)).toBe("Today");
    expect(shortDue("2026-12-31", now)).toBe("Tomorrow");
    expect(shortDue("2026-12-29", now)).toBe("Yesterday");
    expect(shortDue("2026-12-25", now)).toBe(new Date(2026, 11, 25).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" }));
    expect(shortDue("2027-01-02", now)).toBe(new Date(2027, 0, 2).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }));
    expect(shortDue("2026-12-30T09:00", now)).toBe("Today " + new Date(2026, 11, 30, 9, 0).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
  });

  test("by day, those with a time first", () => {
    expect(["2026-12-31", "2026-12-30", "2026-12-30T18:00", "2026-12-30T09:00"].sort(compareDue))
      .toEqual(["2026-12-30T09:00", "2026-12-30T18:00", "2026-12-30", "2026-12-31"]);
  });
});
