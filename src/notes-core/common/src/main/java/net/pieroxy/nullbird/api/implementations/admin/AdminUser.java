package net.pieroxy.nullbird.api.implementations.admin;

import net.pieroxy.nullbird.api.metadata.Required;
import net.pieroxy.nullbird.api.metadata.TypeScriptType;

/**
 * A user as admins see it. Times in epoch milliseconds.
 *
 * @param email      absent if none.
 * @param createdAt  absent for users written by hand in credentials.json.
 * @param lastSeenAt the last use of any of their sessions; absent if they have none left.
 * @param mailFactor they have codes mailed at login.
 * @param totpFactor they have an authenticator app's codes asked at login.
 */
@TypeScriptType
public record AdminUser(@Required String username, String email, @Required boolean admin, Long createdAt, Long lastSeenAt,
                        @Required boolean mailFactor, @Required boolean totpFactor) {
}
