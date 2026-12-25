package net.pieroxy.nullbird.config;

import net.pieroxy.nullbird.utils.logging.LogRetention;
import net.pieroxy.nullbird.webserver.TrustedProxies;

import java.io.File;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.net.SocketException;
import java.net.UnknownHostException;

/**
 * Checks config.json's values before an admin's change is written: one the server couldn't start
 * with is refused, rather than found at the next restart.
 */
public final class ConfigValidation {
  private ConfigValidation() {}

  /** @throws IllegalArgumentException saying, for the admin, what's wrong with the first bad value. */
  public static void validate(Configuration config) {
    validatePorts(config);
    validateAddress(config.getAddress());
    TrustedProxies.parse(config.getTrustedProxies());
    LogRetention.validate(config.getKeepLogFiles());
    if (config.getMaxNoteSizeMb() < 1) throw new IllegalArgumentException("The largest note must be at least 1 MB.");
  }

  /** @throws IllegalArgumentException saying, for the admin, what's wrong with the first bad port. */
  public static void validatePorts(Configuration config) {
    if (config.getHttpPort() < 1 || config.getHttpPort() > 65535) {
      throw new IllegalArgumentException("The HTTP port must be between 1 and 65535.");
    }
    if (config.getTasksPort() == null) return;
    if (config.getTasksPort() < 1 || config.getTasksPort() > 65535) {
      throw new IllegalArgumentException("The Tasks port must be between 1 and 65535.");
    }
    if (config.getTasksPort() == config.getHttpPort()) {
      throw new IllegalArgumentException("Notes and Tasks can't both use port " + config.getHttpPort() + ".");
    }
  }

  /**
   * Nothing to check without a host: no mail is sent. Values are checked as an SMTP command line
   * would carry them: no line breaks.
   *
   * @throws IllegalArgumentException saying, for the admin, what's wrong with the first bad value.
   */
  public static void validate(MailOutConfiguration mail) {
    String host = mail.getHost() == null ? "" : mail.getHost();
    if (host.isBlank()) return;
    boolean name = host.matches("[A-Za-z0-9.-]{1,253}");
    boolean ipv6 = host.matches("\\[?[0-9A-Fa-f.]*:[0-9A-Fa-f.]*:[0-9A-Fa-f:.]*]?");
    if (!name && !ipv6) {
      throw new IllegalArgumentException("The SMTP server must be a host name or an IP address, without a port or a protocol.");
    }
    if (mail.getSecurity() == null) throw new IllegalArgumentException("The connection security must be TLS, STARTTLS or none.");
    if (mail.effectivePort() < 1 || mail.effectivePort() > 65535) throw new IllegalArgumentException("The SMTP port must be between 1 and 65535.");
    String from = mail.getFrom() == null ? "" : mail.getFrom();
    if (from.length() > 254 || !from.matches("[^\\s@<>()\",;:\\\\]+@[A-Za-z0-9.-]+\\.[A-Za-z0-9-]+")) {
      throw new IllegalArgumentException("The sender must be an email address, like notes@example.com.");
    }
    String username = mail.getUsername() == null ? "" : mail.getUsername();
    if (username.isBlank()) return;
    if (username.chars().anyMatch(Character::isISOControl)) throw new IllegalArgumentException("The user name can't contain line breaks or control characters.");
    if (mail.getPassword() == null || mail.getPassword().isEmpty()) throw new IllegalArgumentException("A user name needs a password.");
    if (mail.getPassword().chars().anyMatch(Character::isISOControl)) throw new IllegalArgumentException("The password can't contain line breaks or control characters.");
  }

  /**
   * The TLS files are only checked to be readable files: their content is checked when loaded.
   *
   * @param configFolder what relative TLS paths are resolved against.
   * @throws IllegalArgumentException saying, for the admin, what's wrong with the first bad value.
   */
  public static void validate(MailInConfiguration mail, File configFolder) {
    String hostname = mail.getHostname() == null ? "" : mail.getHostname();
    if (hostname.isBlank()) throw new IllegalArgumentException("The host name is required.");
    if (!isDomain(hostname)) throw new IllegalArgumentException("The host name must be a domain name, like mail.example.com.");
    validateAddress(mail.getSmtpBindAddress());
    if (mail.getSmtpPort() < 1 || mail.getSmtpPort() > 65535) throw new IllegalArgumentException("The SMTP port must be between 1 and 65535.");
    if (mail.getSmtpTimeoutSeconds() < 1) throw new IllegalArgumentException("The timeout must be at least 1 second.");
    if (mail.getMaxConnections() < 1) throw new IllegalArgumentException("The simultaneous connections must be at least 1.");
    if (mail.getMaxMessageSizeBytes() < 1) throw new IllegalArgumentException("The largest message must be at least 1 byte.");
    if (mail.getAcceptedDomains() != null) {
      for (String domain : mail.getAcceptedDomains()) {
        if (!isDomain(domain)) throw new IllegalArgumentException("Accepted domain \"" + domain + "\" isn't a domain name, like example.com.");
      }
    }
    TrustedProxies.parse(mail.getAllowedFrom(), "Allowed sender");
    MailInConfiguration.TlsFiles tls = mail.getTls();
    if (tls == null) return;
    if (blank(tls.getCertFile()) || blank(tls.getKeyFile())) throw new IllegalArgumentException("STARTTLS needs at least a certificate file and a key file.");
    validateReadable("certificate", MailInConfiguration.resolve(configFolder, tls.getCertFile()));
    validateReadable("chain", MailInConfiguration.resolve(configFolder, tls.getChainFile()));
    validateReadable("key", MailInConfiguration.resolve(configFolder, tls.getKeyFile()));
  }

  private static boolean isDomain(String value) {
    return value != null && value.length() <= 253 && value.matches("[A-Za-z0-9-]+(\\.[A-Za-z0-9-]+)*");
  }

  private static boolean blank(String value) {
    return value == null || value.isBlank();
  }

  /** Nothing to check for null: an optional file not given. */
  private static void validateReadable(String what, File file) {
    if (file == null) return;
    if (!file.isFile()) throw new IllegalArgumentException("The " + what + " file " + file + " doesn't exist on the server, or isn't a file.");
    if (!file.canRead()) throw new IllegalArgumentException("The " + what + " file " + file + " can't be read by the server's user.");
  }

  /** Blank (all interfaces), or an address of one of this machine's interfaces: the server couldn't listen on another. */
  private static void validateAddress(String address) {
    if (address == null || address.isBlank()) return;
    InetAddress resolved;
    try {
      resolved = InetAddress.getByName(address.trim());
    } catch (UnknownHostException e) {
      throw new IllegalArgumentException("The address \"" + address + "\" isn't an IP address or a known host name.");
    }
    try {
      if (resolved.isAnyLocalAddress() || NetworkInterface.getByInetAddress(resolved) != null) return;
    } catch (SocketException e) {
      throw new IllegalArgumentException("The network interfaces of this machine couldn't be listed: " + e.getMessage());
    }
    throw new IllegalArgumentException("The address " + address + " isn't one of this machine's: the server couldn't listen on it.");
  }
}
