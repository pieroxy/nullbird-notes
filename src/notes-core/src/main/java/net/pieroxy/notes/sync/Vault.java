package net.pieroxy.notes.sync;

import net.pieroxy.notes.api.metadata.Required;
import net.pieroxy.notes.api.metadata.TypeScriptType;

/**
 * The user's vault, as stored.
 *
 * @param revision 1 when created, one more at each change.
 */
@TypeScriptType
public record Vault(@Required int revision, @Required VaultKeys keys) {}
