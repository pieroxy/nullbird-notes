/** A row's place in its list, in px. */
export interface Row {
  top: number;
  height: number;
}

/** How long a finger holds a row before it moves with it. Under a browser's own long press, about 500 ms. */
const HOLD = 400;
/** How far a finger moves during the hold for it to be a scroll. */
const SLOP = 10;
/** That close to the top or the bottom of what scrolls, in px, it does: faster the closer, up to SCROLL_MAX px per frame. */
const EDGE = 56;
const SCROLL_MAX = 14;
const SETTLE = 150;

/** Where the row {@code from}, {@code dy} px away from its place, would go: past a row once its edge is past that one's middle. */
export function placeOf(rows: Row[], from: number, dy: number): number {
  const { top, height } = rows[from];
  const past = (row: Row, i: number) => i < from ? top + dy < row.top + row.height / 2 : i > from && top + dy + height > row.top + row.height / 2;
  const moved = rows.filter(past).length;
  return dy < 0 ? from - moved : from + moved;
}

/**
 * Puts a list in order by dragging its rows: by their ".grip" with a mouse, by holding them with a
 * finger. While one is dragged, the rows are only shown elsewhere (a CSS transform): the page can be
 * redrawn, and an element that moved for real would lose the touch.
 */
export class DragOrder {
  private drag?: {
    /** What the list was when it started. */
    items: HTMLElement[];
    rows: Row[];
    from: number;
    to: number;
    /** The pointer's, now and at first, and how far the list was scrolled then. */
    y: number;
    startY: number;
    startScroll: number;
    frame: number;
    /** Removes the window's listeners. */
    release: () => void;
  };
  /** A finger on a row, not moving yet. */
  private hold?: { id: number; x: number; y: number; timer: number };
  private touchId?: number;
  private readonly scroller: HTMLElement;

  /**
   * @param scroller what the list scrolls in.
   * @param onMove puts the row {@code from} at {@code to}, and redraws at once.
   */
  constructor(private readonly list: HTMLElement, scroller: HTMLElement, private readonly onMove: (from: number, to: number) => void) {
    this.scroller = scroller;
    list.addEventListener("pointerdown", this.onPointerDown);
    list.addEventListener("touchstart", this.onTouchStart, { passive: true });
    // Not passive: once a row is held, moving it mustn't scroll.
    list.addEventListener("touchmove", this.onTouchMove, { passive: false });
    list.addEventListener("touchend", this.onTouchEnd);
    list.addEventListener("touchcancel", this.onTouchCancel);
    list.addEventListener("contextmenu", this.onContextMenu);
  }

  /** With the list: its listeners go with it. */
  stop() {
    this.cancel();
  }

  /** After a redraw: rows added, removed or moved meanwhile, by another device, end the drag. */
  redrawn() {
    const items = this.drag?.items;
    if (items && (items.length !== this.list.children.length || items.some((item, i) => item !== this.list.children[i]))) this.cancel();
  }

  private readonly onPointerDown = (e: PointerEvent) => {
    if (e.pointerType === "touch" || e.button !== 0 || !(e.target as Element).closest(".grip")) return;
    e.preventDefault();
    const { pointerId } = e;
    const move = (ev: PointerEvent) => {
      if (ev.pointerId === pointerId) this.follow(ev.clientY);
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId === pointerId) this.drop();
    };
    const cancel = (ev: PointerEvent) => {
      if (ev.pointerId === pointerId) this.cancel();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    this.start(e.target as Element, e.clientY, () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
    });
  };

  private readonly onTouchStart = (e: TouchEvent) => {
    if (e.touches.length > 1) {
      this.cancel();
      return;
    }
    const touch = e.changedTouches[0];
    const target = e.target as Element;
    this.endHold();
    this.hold = {
      id: touch.identifier, x: touch.clientX, y: touch.clientY,
      timer: window.setTimeout(() => {
        this.hold = undefined;
        this.touchId = touch.identifier;
        this.start(target, touch.clientY, () => undefined);
      }, HOLD),
    };
  };

  private readonly onTouchMove = (e: TouchEvent) => {
    const touch = [...e.changedTouches].find((t) => t.identifier === (this.hold?.id ?? this.touchId));
    if (!touch) return;
    if (this.hold) {
      if (Math.hypot(touch.clientX - this.hold.x, touch.clientY - this.hold.y) > SLOP) this.endHold();
    } else {
      // A drag that was cancelled too: its finger doesn't start scrolling.
      if (e.cancelable) e.preventDefault();
      this.follow(touch.clientY);
    }
  };

  private readonly onTouchEnd = (e: TouchEvent) => {
    this.endHold();
    if (this.touchId === undefined || ![...e.changedTouches].some((t) => t.identifier === this.touchId)) return;
    this.touchId = undefined;
    // No click: it would open the task, or tick it.
    e.preventDefault();
    this.drop();
  };

  private readonly onTouchCancel = () => {
    this.touchId = undefined;
    this.cancel();
  };

  /** The browser's own menu for a link held with a finger. The mouse's right button keeps it. */
  private readonly onContextMenu = (e: MouseEvent) => {
    if (this.hold || this.touchId !== undefined) e.preventDefault();
  };

  private readonly onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    this.cancel();
  };

  private endHold() {
    clearTimeout(this.hold?.timer);
    this.hold = undefined;
  }

  private start(target: Element, y: number, release: () => void) {
    this.cancel();
    const items = [...this.list.children] as HTMLElement[];
    const from = items.findIndex((item) => item.contains(target));
    if (from < 0) {
      release();
      return;
    }
    window.addEventListener("keydown", this.onKeyDown, true);
    this.drag = {
      items, rows: items.map((item) => ({ top: item.offsetTop, height: item.offsetHeight })), from, to: from,
      y, startY: y, startScroll: this.scroller.scrollTop, frame: requestAnimationFrame(this.scroll), release,
    };
    this.list.classList.add("ordering");
    items[from].classList.add("dragged");
  }

  private follow(y: number) {
    if (!this.drag) return;
    this.drag.y = y;
    this.show();
  }

  /** How far the row is from its place: with the pointer, within the list. */
  private offset(): number {
    const { rows, from, y, startY, startScroll } = this.drag!;
    const { top, height } = rows[from];
    const last = rows[rows.length - 1];
    return Math.max(rows[0].top - top, Math.min(y - startY + this.scroller.scrollTop - startScroll, last.top + last.height - top - height));
  }

  private show() {
    const drag = this.drag!;
    const { items, rows, from } = drag;
    const dy = this.offset();
    const to = drag.to = placeOf(rows, from, dy);
    items.forEach((item, i) => {
      const by = i === from ? dy : i > from && i <= to ? -rows[from].height : i < from && i >= to ? rows[from].height : 0;
      item.style.transform = by === 0 ? "" : "translateY(" + by + "px)";
    });
  }

  /** At each frame of a drag: near an edge, scrolls, as long as the row has somewhere to go that way. */
  private readonly scroll = () => {
    const drag = this.drag;
    if (!drag) return;
    drag.frame = requestAnimationFrame(this.scroll);
    const { top, bottom } = this.scroller.getBoundingClientRect();
    const up = top + EDGE - drag.y;
    const down = drag.y - (bottom - EDGE);
    // Held near an edge without moving, a row stays where it is.
    if (drag.y === drag.startY || (up <= 0 && down <= 0)) return;
    const { rows, from } = drag;
    const dy = this.offset();
    const last = rows[rows.length - 1];
    if (up > 0 ? rows[from].top + dy <= rows[0].top : rows[from].top + dy + rows[from].height >= last.top + last.height) return;
    this.scroller.scrollTop += (up > 0 ? -1 : 1) * Math.ceil(Math.min(1, Math.max(up, down) / EDGE) * SCROLL_MAX);
    this.show();
  };

  private drop() {
    const drag = this.drag;
    if (!drag) return;
    const row = drag.items[drag.from];
    const shown = row.getBoundingClientRect().top;
    this.end();
    if (drag.to !== drag.from) this.onMove(drag.from, drag.to);
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const left = shown - row.getBoundingClientRect().top;
    if (left !== 0) row.animate([{ transform: "translateY(" + left + "px)" }, { transform: "none" }], { duration: SETTLE, easing: "ease-out" });
  }

  /** The rows go back to where they were. */
  private cancel() {
    this.endHold();
    if (this.drag) this.end();
  }

  private end() {
    const { items, from, frame, release } = this.drag!;
    this.drag = undefined;
    cancelAnimationFrame(frame);
    release();
    window.removeEventListener("keydown", this.onKeyDown, true);
    this.list.classList.remove("ordering");
    items[from].classList.remove("dragged");
    for (const item of items) item.style.transform = "";
  }
}
