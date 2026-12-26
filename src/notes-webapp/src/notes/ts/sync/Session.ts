import m from "mithril";
import { NotesSession } from "../../../common/ts/sync/NotesSession";
import { followPageEvents } from "../../../common/ts/sync/PageEvents";
import { HttpSyncApi } from "../../../common/ts/sync/HttpSyncApi";
import { vault } from "./Vault";

/** The notes session of this tab, shared by its pages. */
export const session = new NotesSession(() => new HttpSyncApi(), () => m.redraw(), vault);
followPageEvents(session);
