package net.pieroxy.nullbird.sync;

import net.pieroxy.nullbird.api.metadata.TypeScriptType;

@TypeScriptType
public enum TagOrderStatus {
  /** Stored, or already the order. */
  APPLIED,
  /** The order changed since the change's base: nothing stored. */
  STALE,
  /** Nothing stored: see the message. */
  REJECTED,
}
