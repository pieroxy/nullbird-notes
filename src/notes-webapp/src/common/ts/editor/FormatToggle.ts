import m from "mithril";
import { icon } from "../components/Icons";
import { AccountStorage } from "../utils/AccountStorage";

const FORMATTING_KEY = "notes.formatting";

/** Whether the formatting stripe shows over the Markdown being edited (see ContentEditor); kept on this device. */
export class Formatting {
  private on = load();

  shown(): boolean {
    return this.on;
  }

  toggle() {
    this.on = !this.on;
    try {
      AccountStorage.setItem(FORMATTING_KEY, String(this.on));
    } catch {
      // Unavailable (private browsing, blocked site data): for this page only.
    }
  }
}

function load(): boolean {
  try {
    return AccountStorage.getItem(FORMATTING_KEY) === "true";
  } catch {
    return false;
  }
}

/** The button showing and hiding the stripe. */
export function formatToggle(formatting: Formatting): m.Children {
  return m("button.icon.formattoggle" + (formatting.shown() ? ".active" : ""), {
    type: "button", title: "Formatting", "aria-label": "Formatting", "aria-pressed": String(formatting.shown()),
    onclick: () => formatting.toggle(),
  }, icon("type"));
}
