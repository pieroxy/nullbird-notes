package net.pieroxy.nullbird.sync;

import net.pieroxy.nullbird.api.metadata.Required;
import net.pieroxy.nullbird.api.metadata.TypeScriptType;

/**
 * A tag's options replaced: the last change for a tag wins, whichever device it came from.
 *
 * @param options absent: back to none.
 */
@TypeScriptType
public record TagOptionsChange(@Required String tag, TagOptions options) {
}
