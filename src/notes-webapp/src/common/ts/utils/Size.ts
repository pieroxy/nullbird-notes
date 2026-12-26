/** A size in bytes as "812 KB" or "12.5 MB". */
export function size(bytes: number): string {
  if (bytes < 1024 * 1024) return Math.max(1, Math.round(bytes / 1024)) + " KB";
  const mb = bytes / (1024 * 1024);
  return (mb < 10 ? mb.toFixed(1).replace(/\.0$/, "") : Math.round(mb).toString()) + " MB";
}
