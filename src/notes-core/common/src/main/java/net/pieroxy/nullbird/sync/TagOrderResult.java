package net.pieroxy.nullbird.sync;

import net.pieroxy.nullbird.api.metadata.Required;
import net.pieroxy.nullbird.api.metadata.TypeScriptType;

/**
 * What became of a {@link TagOrderChange}.
 *
 * @param message why it was rejected; absent otherwise.
 * @param order   the order now, whatever the status; absent if there's none.
 */
@TypeScriptType
public record TagOrderResult(@Required TagOrderStatus status, String message, TagOrder order) {
}
