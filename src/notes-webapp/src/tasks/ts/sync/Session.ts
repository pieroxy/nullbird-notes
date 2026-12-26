import m from "mithril";
import { HttpSyncApi } from "../../../common/ts/sync/HttpSyncApi";
import { NotesSession } from "../../../common/ts/sync/NotesSession";
import { followPageEvents } from "../../../common/ts/sync/PageEvents";

/** The tasks session of this tab, shared by its pages. */
export const session = new NotesSession(() => new HttpSyncApi(), () => m.redraw());
followPageEvents(session);
