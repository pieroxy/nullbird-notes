import { ApiEndpoints } from "../../../common/ts/auto/ApiEndpoints";
import { ChangesPage, NoteRequest, NotesResult, PushApiOutput, TagEditOutput } from "../../../common/ts/auto/api-types";
import { PushBatch, SyncApi } from "../../../common/ts/sync/SyncApi";

/** Notes' own endpoints. */
export class HttpSyncApi implements SyncApi {
  async maxNoteSize(signal: AbortSignal): Promise<number> {
    return (await ApiEndpoints.ServerInfo.call({}, { signal })).maxNoteSize;
  }

  changes(since: number, wait: boolean, signal: AbortSignal): Promise<ChangesPage> {
    return ApiEndpoints.Changes.call({ since, wait }, { signal });
  }

  getNotes(notes: NoteRequest[], signal: AbortSignal): Promise<NotesResult> {
    return ApiEndpoints.GetNotes.call({ notes }, { signal });
  }

  push(deviceId: string, batch: PushBatch, signal: AbortSignal): Promise<PushApiOutput> {
    return ApiEndpoints.Push.call({ deviceId, ...batch }, { signal });
  }

  renameTag(deviceId: string, from: string, to: string, signal: AbortSignal): Promise<TagEditOutput> {
    return ApiEndpoints.RenameTag.call({ deviceId, from, to }, { signal });
  }

  deleteTag(deviceId: string, tag: string, signal: AbortSignal): Promise<TagEditOutput> {
    return ApiEndpoints.DeleteTag.call({ deviceId, tag }, { signal });
  }

  async trashedText(noteId: string, signal: AbortSignal): Promise<string> {
    return (await ApiEndpoints.TrashedNote.call({ noteId }, { signal })).text;
  }

  async purge(noteIds: string[], signal: AbortSignal): Promise<string[]> {
    return (await ApiEndpoints.PurgeNotes.call({ noteIds }, { signal })).noteIds;
  }
}
