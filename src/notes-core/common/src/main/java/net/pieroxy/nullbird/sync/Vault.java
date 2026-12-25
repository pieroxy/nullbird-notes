package net.pieroxy.nullbird.sync;

import net.pieroxy.nullbird.api.metadata.Required;
import net.pieroxy.nullbird.api.metadata.TypeScriptType;

/**
 * The user's vault, as stored.
 *
 * @param revision 1 when created, one more at each change.
 */
@TypeScriptType
public record Vault(@Required int revision, @Required VaultKeys keys) {}
