import m from "mithril";
import { CopyableText } from "../../../common/ts/components/CopyableText";
import { notify } from "../../../common/ts/components/Toasts";
import { ApiEndpoints } from "../../../common/ts/auto/ApiEndpoints";
import { TaskNode } from "../sync/TaskTree";

/** The domain of the addresses, null while the server doesn't receive mail: asked once per page load. */
let domain: Promise<string | null> | undefined;

export interface TaskMailSectionAttrs {
  node: TaskNode;
}

/** A list's mail-to-task address: on, the server gives it one; off, it takes it away, and on again, gives another. */
export class TaskMailSection implements m.ClassComponent<TaskMailSectionAttrs> {
  private domain?: string | null;
  private loadError?: string;
  private busy = false;
  /** What the server answered, until sync brings it: an ID, or null once off. */
  private answered?: string | null;

  oninit() {
    domain ??= ApiEndpoints.TaskMail.call({}).then((output) => output.domain ?? null);
    domain.then((found) => {
      this.domain = found;
    }, (e) => {
      domain = undefined;
      this.loadError = "The mail settings couldn't be loaded: " + (e as Error).message;
    }).finally(() => m.redraw());
  }

  view({ attrs: { node } }: m.Vnode<TaskMailSectionAttrs>): m.Children {
    if (this.answered !== undefined && this.answered === (node.mail ?? null)) this.answered = undefined;
    const mail = this.answered !== undefined ? this.answered : node.mail;
    if (this.loadError) return m("p.errormessage", { role: "alert" }, this.loadError);
    if (this.domain === undefined) return null;
    if (this.domain === null) return m("p.muted", "Tasks can't be added by mail: this server doesn't receive mail. Your administrator can turn it on.");
    return [
      m("label.taskflag", [
        m("input", { type: "checkbox", checked: !!mail, onchange: (e: Event) => this.set(node, (e.target as HTMLInputElement).checked) }),
        "Add tasks by mail",
      ]),
      mail ? m(CopyableText, {
        text: mail + "@" + this.domain, kind: "link",
        hint: "Mail sent to this address becomes a task, last in this list. Turned off then on, it's another address.",
        selectedHint: "Selected: copy it with Ctrl+C or ⌘C.",
      }) : null,
    ];
  }

  private set(node: TaskNode, on: boolean) {
    if (this.busy) return;
    this.busy = true;
    ApiEndpoints.SetTaskMail.call({ taskId: node.id, on }).then((output) => {
      this.answered = output.mail ?? null;
    }, (e) => {
      notify((on ? "No address: " : "The address wasn't removed: ") + (e as Error).message);
    }).finally(() => {
      this.busy = false;
      m.redraw();
    });
  }
}
