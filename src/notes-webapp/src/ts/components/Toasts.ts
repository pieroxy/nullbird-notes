import m from "mithril";
import { iconButton } from "./Icons";

/** How long a notice shows. */
const NOTICE_SECONDS = 10;
/** Past this, a toast's closing is over, should its animation not end. */
const CLOSING_MS = 400;

interface Notice {
  id: number;
  message: string;
  undo?: () => void;
}

interface Question {
  id: number;
  message: string;
  action: string;
  danger: boolean;
  answer: (yes: boolean) => void;
}

let nextId = 0;
let notice: Notice | undefined;
let noticeTimer: ReturnType<typeof setTimeout> | undefined;
let question: Question | undefined;

/** A message at the top for a few seconds, with what undoes it. It replaces the one showing. */
export function notify(message: string, undo?: () => void) {
  clearTimeout(noticeTimer);
  notice = { id: ++nextId, message, undo };
  noticeTimer = setTimeout(dismissNotice, NOTICE_SECONDS * 1000);
  m.redraw();
}

function dismissNotice() {
  clearTimeout(noticeTimer);
  notice = undefined;
  m.redraw();
}

/**
 * A question at the top, answered with {@code action} (the button's label, what it does) or Cancel:
 * modal, a press outside or Escape is Cancel. Never expires. One asked while another shows cancels it.
 *
 * @param danger an action that can't be taken back: in red, and Cancel gets the focus, not it.
 */
export function ask(message: string, options: { action: string; danger?: boolean }): Promise<boolean> {
  question?.answer(false);
  // Given back before what answering does: that may move it.
  const before = document.activeElement;
  return new Promise((resolve) => {
    const asked: Question = {
      id: ++nextId, message, action: options.action, danger: !!options.danger,
      answer: (yes) => {
        if (question !== asked) return;
        question = undefined;
        if (before instanceof HTMLElement && before.isConnected) before.focus();
        resolve(yes);
        m.redraw();
      },
    };
    question = asked;
    m.redraw();
  });
}

/** A toast's closing: it slides up (see onbeforeremove), then goes. */
function slideOut(dom: Element): Promise<void> {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return Promise.resolve();
  dom.classList.add("closing");
  return new Promise<void>((resolve) => {
    // Its own animation only: the countdown bar's ends here too.
    dom.addEventListener("animationend", (e) => { if (e.target === dom) resolve(); });
    setTimeout(resolve, CLOSING_MS);
  });
}

const NoticeToast: m.Component<{ notice: Notice }> = {
  onbeforeremove: ({ dom }) => slideOut(dom),
  view: ({ attrs: { notice } }) => m(".toast", { role: "status" }, [
    m("span.toastmessage", notice.message),
    notice.undo ? m("button.plain", {
      type: "button",
      onclick: () => {
        notice.undo?.();
        dismissNotice();
      },
    }, "Undo") : null,
    iconButton("x", "Dismiss", dismissNotice),
    m(".toastcountdown", { style: { animationDuration: NOTICE_SECONDS + "s" } }),
  ]),
};

/**
 * Keeps the focus in it, and the keys from the page: on the window, capturing, ahead of the page's
 * shortcuts and of a dialog's own Escape under it. Enter and Space still press its buttons.
 */
class QuestionToast implements m.ClassComponent<{ question: Question }> {
  private question?: Question;
  private readonly onKeyDown = (e: KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === "Escape") {
      e.preventDefault();
      this.question?.answer(false);
    } else if (e.key === "Tab") {
      const buttons = [...document.querySelectorAll<HTMLElement>(".toast.question button")];
      const at = buttons.indexOf(document.activeElement as HTMLElement);
      e.preventDefault();
      buttons[(at + (e.shiftKey ? -1 : 1) + buttons.length) % buttons.length]?.focus();
    }
  };

  oncreate({ attrs, dom }: m.VnodeDOM<{ question: Question }>) {
    window.addEventListener("keydown", this.onKeyDown, true);
    dom.querySelector<HTMLElement>(attrs.question.danger ? "button.cancel" : "button.action")?.focus();
  }

  onbeforeremove({ dom }: m.VnodeDOM<{ question: Question }>) {
    window.removeEventListener("keydown", this.onKeyDown, true);
    return slideOut(dom);
  }

  view({ attrs: { question } }: m.Vnode<{ question: Question }>): m.Children {
    this.question = question;
    return m(".toast.question", { role: "alertdialog", "aria-modal": "true", "aria-labelledby": "toastquestion" + question.id }, [
      m("span.toastmessage", { id: "toastquestion" + question.id }, question.message),
      m(".toastbuttons", [
        m("button.plain.cancel", { type: "button", onclick: () => question.answer(false) }, "Cancel"),
        m("button.action" + (question.danger ? ".danger" : ""), { type: "button", onclick: () => question.answer(true) }, question.action),
      ]),
    ]);
  }
}

/**
 * The notice and the question showing, at the top of every page: mounted beside the pages (see
 * index.ts). The question dims what's under it.
 */
export const ToastHost: m.Component = {
  // Keyed lists without holes: mithril refuses nulls among keyed children.
  view: () => [
    ...(question ? [m(".toastscrim", { key: "scrim " + question.id, onclick: () => question?.answer(false) })] : []),
    m(".toasts", { key: "toasts" }, [
      ...(question ? [m(QuestionToast, { key: question.id, question })] : []),
      ...(notice ? [m(NoticeToast, { key: notice.id, notice })] : []),
    ]),
  ],
};
