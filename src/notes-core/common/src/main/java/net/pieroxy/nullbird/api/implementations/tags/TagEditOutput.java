package net.pieroxy.nullbird.api.implementations.tags;

import net.pieroxy.nullbird.api.metadata.Required;
import net.pieroxy.nullbird.api.metadata.TypeScriptType;

import java.util.List;

/** @param noteIds the notes changed, deleted ones included. */
@TypeScriptType
public record TagEditOutput(@Required List<String> noteIds) {
}
