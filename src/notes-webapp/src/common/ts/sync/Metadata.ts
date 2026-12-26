import { MetaChange, NoteInfo, PushResult, PushStatus, RejectReason } from "../auto/api-types";
import { LocalNote, MetaOps } from "./LocalNote";
import { normalizeTag, SEPARATOR } from "../utils/TagTree";

/**
 * A note's tags and options, as pure functions. What the user sees is the server's values with
 * the operations not acknowledged yet applied on top: in flight first, then not sent.
 */

// The boolean options (see isOn), as the server names them (NoteOptions.java).
/** Starred, in the UI: in the star menu, and at the top of the list. "pinned" as in Simplenote. */
export const PINNED = "pinned";
/** Its text rendered as Markdown. */
export const MARKDOWN = "markdown";
export const MONOSPACE = "monospace";
export const NOWRAP = "nowrap";
/** A starred note's place in the star menu (see StarOrder). Not a boolean; unknown to the server. */
export const STAR_RANK = "starrank";
/** A line above the starred note in the star menu. Unknown to the server. */
export const STAR_BREAK = "starbreak";
/** Not a boolean: the token of the note's public link. Set by the server only (see PublishPanel). */
export const PUBLISHED = "published";
/** A level of a nested tag (see TagTree): "acme" in "work/clients/acme". */
export const MAX_TAG_LENGTH = 64;
/** A whole nested tag. */
export const MAX_TAG_PATH_LENGTH = 255;
export const TAG_RULE = "A tag is 1 to " + MAX_TAG_LENGTH + " characters per level, without spaces.";

/**
 * A tag name to give, as the server (SyncService.isValidTag), once normalized (see normalizeTag):
 * no empty level, 1 to {@link MAX_TAG_LENGTH} characters per level and {@link MAX_TAG_PATH_LENGTH}
 * in all, no whitespace, no control characters, no bidi controls (they'd show it as another name).
 * Joiners and variation selectors are fine: emoji need them.
 */
export function isValidTag(tag: string): boolean {
  const length = [...tag].length;
  if (length === 0 || length > MAX_TAG_PATH_LENGTH || tag !== normalizeTag(tag)) return false;
  if (tag.split(SEPARATOR).some((level) => [...level].length > MAX_TAG_LENGTH)) return false;
  return !/[\s\p{Zs}\p{Cc}\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/u.test(tag);
}

export function tagsOf(note: LocalNote): string[] {
  let tags = note.info?.tags ?? [];
  for (const ops of opsOf(note)) {
    tags = tags.filter((tag) => !ops.removeTags.includes(tag));
    for (const tag of ops.addTags) if (!tags.includes(tag)) tags = [...tags, tag];
  }
  return tags;
}

export function optionsOf(note: LocalNote): { [key: string]: string } {
  const options = { ...note.info?.options };
  for (const ops of opsOf(note)) {
    for (const key of ops.unsetOptions) delete options[key];
    Object.assign(options, ops.setOptions);
  }
  return options;
}

/** A boolean option: on when set to "true". */
export function isOn(note: LocalNote, key: string): boolean {
  return optionsOf(note)[key] === "true";
}

/** The token of its public link, if it's published. */
export function publishedToken(note: LocalNote): string | undefined {
  return optionsOf(note)[PUBLISHED];
}

function opsOf(note: LocalNote): MetaOps[] {
  return [note.pendingMeta?.ops, note.metaOps].filter((ops): ops is MetaOps => ops !== undefined);
}

export function noOps(): MetaOps {
  return { addTags: [], removeTags: [], setOptions: {}, unsetOptions: [] };
}

export function addTag(ops: MetaOps, tag: string): MetaOps {
  return { ...ops, addTags: ops.addTags.includes(tag) ? ops.addTags : [...ops.addTags, tag], removeTags: ops.removeTags.filter((t) => t !== tag) };
}

export function removeTag(ops: MetaOps, tag: string): MetaOps {
  return { ...ops, addTags: ops.addTags.filter((t) => t !== tag), removeTags: ops.removeTags.includes(tag) ? ops.removeTags : [...ops.removeTags, tag] };
}

/** {@code value} undefined resets the option to its default. */
export function setOption(ops: MetaOps, key: string, value: string | undefined): MetaOps {
  const setOptions = { ...ops.setOptions };
  delete setOptions[key];
  const unsetOptions = ops.unsetOptions.filter((k) => k !== key);
  if (value === undefined) return { ...ops, setOptions, unsetOptions: [...unsetOptions, key] };
  return { ...ops, setOptions: { ...setOptions, [key]: value }, unsetOptions };
}

/** {@code tags} with {@code from} renamed to {@code to} (undefined: removed), each once. */
export function retagged(tags: string[], from: string, to: string | undefined): string[] {
  if (!tags.includes(from)) return tags;
  const result: string[] = [];
  for (const tag of tags) {
    const now = tag === from ? to : tag;
    if (now !== undefined && !result.includes(now)) result.push(now);
  }
  return result;
}

/** {@code ops} once {@code from} is renamed to {@code to} (undefined: removed) on every note (see TagEvent). */
export function retaggedOps(ops: MetaOps, from: string, to: string | undefined): MetaOps {
  return { ...ops, addTags: retagged(ops.addTags, from, to), removeTags: retagged(ops.removeTags, from, to) };
}

/**
 * {@code note} once {@code from} is renamed to {@code to} (undefined: removed) on every note: its
 * changes not confirmed yet, and the server's tags as known, which the server changed too.
 */
export function retaggedNote(note: LocalNote, from: string, to: string | undefined): LocalNote {
  const mentions = (ops?: MetaOps) => !!ops && (ops.addTags.includes(from) || ops.removeTags.includes(from));
  if (!note.info?.tags.includes(from) && !mentions(note.metaOps) && !mentions(note.pendingMeta?.ops)) return note;
  const info = note.info && note.info.tags.includes(from) ? { ...note.info, tags: retagged(note.info.tags, from, to) } : note.info;
  const metaOps = note.metaOps && retaggedOps(note.metaOps, from, to);
  const pendingMeta = note.pendingMeta && { ...note.pendingMeta, ops: retaggedOps(note.pendingMeta.ops, from, to) };
  return { ...note, info, metaOps, pendingMeta };
}

/** {@code later} applied after {@code earlier}, as one set of operations. */
export function mergeOps(earlier: MetaOps, later: MetaOps): MetaOps {
  let ops = earlier;
  for (const tag of later.removeTags) ops = removeTag(ops, tag);
  for (const tag of later.addTags) ops = addTag(ops, tag);
  for (const key of later.unsetOptions) ops = setOption(ops, key, undefined);
  for (const [key, value] of Object.entries(later.setOptions)) ops = setOption(ops, key, value);
  return ops;
}

/**
 * Operations wait for the server to have the note, or go along with the text that creates it (see
 * SyncEngine): a change to one it doesn't have is refused. They wait for a delete being sent, too:
 * a change to a deleted note is ignored, and this one may be out of the trash already.
 */
export function hasMetaToPush(note: LocalNote): boolean {
  return note.metaOps !== undefined && !note.pendingMeta && note.baseRevision > 0 && !note.pending?.deleted;
}

/** {@code note} with its metadata push in flight: saved before sending, so that a retry reuses the changeId. */
export function prepareMeta(note: LocalNote, changeId: string): LocalNote {
  return { ...note, pendingMeta: { changeId, ops: note.metaOps! }, metaOps: undefined };
}

export function metaChangeOf(note: LocalNote): MetaChange {
  const { changeId, ops } = note.pendingMeta!;
  return { changeId, noteId: note.id, ...ops };
}

/**
 * {@code note} after the server's answer to its metadata push. A refusal drops the operations, unless
 * the text they went along with was refused: they wait for it, then.
 */
export function applyMetaResult(note: LocalNote, result: PushResult): LocalNote {
  const cleared = { ...note, pendingMeta: undefined };
  if (result.reason === RejectReason.UNKNOWN_NOTE && note.baseRevision === 0) {
    return { ...cleared, metaOps: mergeOps(note.pendingMeta!.ops, note.metaOps ?? noOps()) };
  }
  if (result.status === PushStatus.REJECTED || !result.note) {
    return { ...cleared, metaError: { reason: result.reason ?? "UNKNOWN", message: result.message ?? "Refused by the server." } };
  }
  return { ...cleared, metaError: undefined, info: newer(note.info, result.note) };
}

function newer(current: NoteInfo | undefined, candidate: NoteInfo): NoteInfo {
  return current && current.seq > candidate.seq ? current : candidate;
}

/** The metadata state of {@code from}, carried over onto a rebuilt note. */
export function metaStateOf(from: LocalNote | undefined): Pick<LocalNote, "metaOps" | "pendingMeta" | "metaError"> {
  return from ? { metaOps: from.metaOps, pendingMeta: from.pendingMeta, metaError: from.metaError } : {};
}
