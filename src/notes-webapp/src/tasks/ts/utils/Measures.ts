/** "1h30", "45m", "2h": as typed, as shown. */
export function formatDuration(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return rest + "m";
  return hours + "h" + (rest === 0 ? "" : String(rest).padStart(2, "0"));
}

/** "1h30", "1h 30m", "45m", "45 min", "2h", case and spaces ignored. @return minutes; undefined if it isn't one, or is none. */
export function parseDuration(typed: string): number | undefined {
  const match = /^(?:(\d{1,4})\s*h\s*(?:(\d{1,2})\s*(?:m|min)?)?|(\d{1,6})\s*(?:m|min))$/i.exec(typed.trim());
  if (!match) return undefined;
  const minutes = match[3] !== undefined ? Number(match[3]) : Number(match[1]) * 60 + Number(match[2] ?? 0);
  return minutes > 0 && minutes <= 999_999 && (match[2] === undefined || Number(match[2]) < 60) ? minutes : undefined;
}

/** Up to two decimals, none trailing. */
export function formatEffort(effort: number): string {
  return String(Math.round(effort * 100) / 100);
}
