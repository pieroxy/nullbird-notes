import { ApiEndpoints } from "../auto/ApiEndpoints";
import { Platform } from "./Platform";

/** Fetched once, shared by the pages that show it (login, My Account). */
let text: string | undefined;
let asking = false;

/** The version shown at the bottom of the login page and My Account: the server's, and what runs the web app. */
export const VersionInfo = {
  /** Asks the server, once: on a page's oninit. Asked again by the next page if it failed. */
  load(): void {
    if (text !== undefined || asking) return;
    asking = true;
    ApiEndpoints.Version.call({})
      .then((output) => (text = "Version " + output.version + " (" + output.revision + ") · " + Platform.appVersion()))
      .catch(() => undefined)
      .finally(() => (asking = false));
  },

  /** "Version 1.3.0 (abc1234) · iOS 1.1.0", once known. */
  text(): string | undefined {
    return text;
  },
};
