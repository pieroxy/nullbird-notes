/** A horizontal swipe, followed as the finger moves. */
export interface SwipeDrag {
  /** {@code dx}: from where the touch started. */
  move(dx: number): void;
  /** {@code velocity}: in px/ms, over the last {@link VELOCITY_SPAN} ms; 0 if the touch was cancelled. */
  end(dx: number, velocity: number): void;
}

/** How far a touch moves before it's told horizontal or vertical. */
const LOCK = 10;
const VELOCITY_SPAN = 100;

/**
 * Horizontal swipes on {@code root}, by touch. Vertical ones are left to the browser, and so are
 * those content scrolled sideways takes, until it's scrolled to its end.
 * @param start for a swipe to the right (1) or the left (-1): its drag, or none to leave it alone.
 * @return what stops listening.
 */
export function onSwipe(root: HTMLElement, start: (dir: 1 | -1) => SwipeDrag | undefined): () => void {
  let touch: { id: number; x: number; y: number; path: EventTarget[]; samples: { t: number; x: number }[]; drag?: SwipeDrag } | undefined;

  const find = (e: TouchEvent) => touch && [...e.changedTouches].find((t) => t.identifier === touch!.id);

  const onStart = (e: TouchEvent) => {
    if (touch) return;
    const t = e.changedTouches[0];
    touch = { id: t.identifier, x: t.clientX, y: t.clientY, path: e.composedPath(), samples: [{ t: e.timeStamp, x: t.clientX }] };
  };

  const onMove = (e: TouchEvent) => {
    const t = find(e);
    if (!touch || !t) return;
    const dx = t.clientX - touch.x;
    const dy = t.clientY - touch.y;
    if (!touch.drag) {
      if (Math.abs(dx) < LOCK && Math.abs(dy) < LOCK) return;
      const dir = dx > 0 ? 1 : -1;
      touch.drag = Math.abs(dx) > Math.abs(dy) && !takenByContent(touch.path, root, dir) ? start(dir) : undefined;
      if (!touch.drag) {
        touch = undefined;
        return;
      }
    }
    e.preventDefault();
    touch.samples.push({ t: e.timeStamp, x: t.clientX });
    while (touch.samples.length > 2 && e.timeStamp - touch.samples[0].t > VELOCITY_SPAN) touch.samples.shift();
    touch.drag.move(dx);
  };

  const onEnd = (e: TouchEvent) => {
    const t = find(e);
    if (!touch || !t) return;
    const { drag, samples, x } = touch;
    touch = undefined;
    if (!drag) return;
    const first = samples[0];
    const elapsed = e.timeStamp - first.t;
    drag.end(t.clientX - x, e.type === "touchend" && elapsed > 0 ? (t.clientX - first.x) / elapsed : 0);
  };

  root.addEventListener("touchstart", onStart, { passive: true });
  // Not passive: once a swipe is horizontal, its moves mustn't scroll.
  root.addEventListener("touchmove", onMove, { passive: false });
  root.addEventListener("touchend", onEnd);
  root.addEventListener("touchcancel", onEnd);
  return () => {
    root.removeEventListener("touchstart", onStart);
    root.removeEventListener("touchmove", onMove);
    root.removeEventListener("touchend", onEnd);
    root.removeEventListener("touchcancel", onEnd);
  };
}

/** Whether something under the finger scrolls sideways that way still, or is a slider. Shadow roots included. */
function takenByContent(path: EventTarget[], root: HTMLElement, dir: 1 | -1): boolean {
  for (const node of path) {
    if (node === root) return false;
    if (!(node instanceof Element)) continue;
    if (node instanceof HTMLInputElement && node.type === "range") return true;
    const room = node.scrollWidth - node.clientWidth;
    if (room <= 1) continue;
    const overflow = getComputedStyle(node).overflowX;
    if (overflow !== "auto" && overflow !== "scroll") continue;
    if (dir === 1 ? node.scrollLeft > 0 : node.scrollLeft < room - 1) return true;
  }
  return false;
}
