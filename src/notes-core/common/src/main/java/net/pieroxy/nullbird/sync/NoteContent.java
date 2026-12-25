package net.pieroxy.nullbird.sync;

import net.pieroxy.nullbird.api.metadata.Required;
import net.pieroxy.nullbird.api.metadata.TypeScriptType;

/**
 * @param content absent for a deleted note. A splice of the requested {@code haveRevision}, or
 *                with no prefix nor suffix (the full text) when that's smaller or impossible.
 */
@TypeScriptType
public record NoteContent(@Required NoteInfo note, Splice content) {
}
