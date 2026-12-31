import { formatDuration, formatEffort, parseDuration } from "../../ts/utils/Measures";

describe("Measures", () => {
  test("durations as typed, and shown so", () => {
    expect(["1h30", "1h 30m", "1H30MIN", "90m", "90 min", "1h30m"].map(parseDuration)).toEqual([90, 90, 90, 90, 90, 90]);
    expect(parseDuration("2h")).toBe(120);
    expect(parseDuration("1h05")).toBe(65);
    for (const typed of ["90", "1h60", "0m", "1.5h", "", "h", "1d"]) expect(parseDuration(typed)).toBeUndefined();
    expect([45, 60, 90, 65, 600].map(formatDuration)).toEqual(["45m", "1h", "1h30", "1h05", "10h"]);
  });

  test("efforts with up to two decimals, none trailing", () => {
    expect([3, 0.5, 0.1 + 0.2, 1.005].map(formatEffort)).toEqual(["3", "0.5", "0.3", "1"]);
  });
});
