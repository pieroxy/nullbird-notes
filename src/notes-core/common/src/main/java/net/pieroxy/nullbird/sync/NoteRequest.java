package net.pieroxy.nullbird.sync;

import net.pieroxy.nullbird.api.metadata.Required;
import net.pieroxy.nullbird.api.metadata.TypeScriptType;

/** @param haveRevision the revision the client holds, if any: the content then comes as a splice of it. */
@TypeScriptType
public record NoteRequest(@Required String id, Integer haveRevision) {
}
