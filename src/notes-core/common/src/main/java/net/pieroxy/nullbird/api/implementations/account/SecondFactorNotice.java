package net.pieroxy.nullbird.api.implementations.account;

import net.pieroxy.nullbird.config.UserCredential;
import net.pieroxy.nullbird.mail.Mail;
import net.pieroxy.nullbird.services.IServiceProvider;

import java.io.IOException;
import java.util.logging.Logger;

/**
 * Tells the user their second factor changed: if it wasn't them, they learn that someone has their
 * password. Not sent is logged, and doesn't undo the change.
 */
public final class SecondFactorNotice {
  private final static Logger LOGGER = Logger.getLogger(SecondFactorNotice.class.getName());

  private SecondFactorNotice() {
  }

  /**
   * To the address the mail factor used.
   *
   * @param newAddress null if it was turned off.
   */
  static void mailChanged(IServiceProvider serviceProvider, String username, String oldAddress, String newAddress) {
    if (newAddress == null) {
      send(serviceProvider, username, oldAddress, "two-step verification by mail turned off",
          "Two-step verification by mail was turned off for your " + serviceProvider.getApp().name() + " account \"" + username + "\".\n\n");
    } else {
      send(serviceProvider, username, oldAddress, "two-step verification address changed",
          "Codes for your " + serviceProvider.getApp().name() + " account \"" + username + "\" are now mailed to " + newAddress + ", no longer to this address.\n\n");
    }
  }

  /**
   * To the mail factor's address, else the user's contact address, else nobody.
   *
   * @param user as before the change.
   * @param removed turned off, rather than moved to another app.
   */
  static void totpChanged(IServiceProvider serviceProvider, UserCredential user, boolean removed) {
    String to = user.mailFactor() != null ? user.mailFactor().getAddress() : user.getEmail();
    if (to == null || to.isBlank()) return;
    String username = user.getUsername();
    if (removed) {
      send(serviceProvider, username, to, "authenticator app turned off",
          "Codes from an authenticator app are no longer asked for your " + serviceProvider.getApp().name() + " account \"" + username + "\".\n\n");
    } else {
      send(serviceProvider, username, to, "authenticator app changed",
          "Codes for your " + serviceProvider.getApp().name() + " account \"" + username + "\" now come from a newly set up authenticator app: the previous one no longer works.\n\n");
    }
  }

  /**
   * To the mail factor's address, else the user's contact address, else nobody.
   *
   * @param user as before the reset.
   */
  public static void resetByAdmin(IServiceProvider serviceProvider, UserCredential user) {
    String to = user.mailFactor() != null ? user.mailFactor().getAddress() : user.getEmail();
    if (to == null || to.isBlank()) return;
    send(serviceProvider, user.getUsername(), to, "two-step verification reset",
        "An administrator turned off two-step verification for your " + serviceProvider.getApp().name() + " account \"" + user.getUsername() + "\": "
            + "only your password is asked at login now. Set it up again in Settings, Security.\n\n");
  }

  private static void send(IServiceProvider serviceProvider, String username, String to, String what, String details) {
    String app = serviceProvider.getApp().name();
    String subject = app + ": " + what;
    try {
      serviceProvider.getSecondFactorService().sendNotice(new Mail(to, subject, details
          + "If you didn't do it, someone knows your " + app + " password: change it, and set up two-step verification again.\n"));
      LOGGER.info("2FA notice for \"" + username + "\" sent to " + to + ": " + subject);
    } catch (IOException | IllegalArgumentException e) {
      LOGGER.warning("2FA notice for \"" + username + "\" to " + to + " not sent: " + e.getMessage());
    }
  }
}
