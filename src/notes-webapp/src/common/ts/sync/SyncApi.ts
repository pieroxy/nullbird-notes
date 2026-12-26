import { ChangesPage, MetaChange, NoteChange, NoteDefaults, NoteRequest, NotesResult, PushApiOutput, TagEditOutput, TagOptionsChange, TagOrderChange } from "../auto/api-types";

/** What a push sends. */
export interface PushBatch {
  changes: NoteChange[];
  metaChanges: MetaChange[];
  tagOrder?: TagOrderChange;
  tagOptions?: TagOptionsChange[];
  noteDefaults?: NoteDefaults;
  /** The cursor, for the server to rewrite changes made before tags were renamed (see TagEvent). */
  since: number;
}

/** What the sync engine needs from the server: an interface, so that tests can stand in for it. */
export interface SyncApi {
  maxNoteSize(signal: AbortSignal): Promise<number>;
  changes(since: number, wait: boolean, signal: AbortSignal): Promise<ChangesPage>;
  getNotes(notes: NoteRequest[], signal: AbortSignal): Promise<NotesResult>;
  push(deviceId: string, batch: PushBatch, signal: AbortSignal): Promise<PushApiOutput>;
  renameTag(deviceId: string, from: string, to: string, signal: AbortSignal): Promise<TagEditOutput>;
  deleteTag(deviceId: string, tag: string, signal: AbortSignal): Promise<TagEditOutput>;
  /** A deleted note's text, for the trash. */
  trashedText(noteId: string, signal: AbortSignal): Promise<string>;
  /** @return those deleted for good: the others weren't deleted on the server, or not yet. */
  purge(noteIds: string[], signal: AbortSignal): Promise<string[]>;
}
