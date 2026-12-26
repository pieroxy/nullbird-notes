import m from "mithril";
import { PageSection } from "../components/SectionedPage";

/** What the pages the apps share (login, Settings, Administration) need from the app they're in. */
export interface HostApp {
  /** As users see it, e.g. "Notes". */
  readonly name: string;
  /** What it keeps, within a sentence: "note" and "notes". */
  readonly item: string;
  readonly items: string;
  /** Whether it has an emoji button, which Settings then offers to show or hide. */
  readonly emojiButton: boolean;
  /** Its name, drawn. */
  logo(): m.Children;
  /** Opens {@code username}'s data unless it is already: its sync goes on while these pages show. */
  open(username: string): void;
  /** How the sync is doing, in the top bar; nothing while there's none. */
  syncStatus(): m.Children;
  /** The app's own sections of Settings. Called once per page opened. */
  settingsSections(): PageSection[];
  /** Asks the user first if logging out would lose something. False: don't. */
  confirmLogout(): Promise<boolean>;
  /** Deletes this device's copy of {@code username}'s data. */
  forget(username: string): Promise<void>;
}
