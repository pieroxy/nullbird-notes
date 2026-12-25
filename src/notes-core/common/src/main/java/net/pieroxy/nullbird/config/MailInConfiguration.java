package net.pieroxy.nullbird.config;

import java.io.File;
import java.util.ArrayList;
import java.util.List;

/**
 * config.json's "mailIn": the SMTP server receiving mail for Notes. Absent: off. Its fields are those
 * of MOM's SMTP sink, plus {@link #allowedFrom}.
 */
public class MailInConfiguration {
  public static final String DEFAULT_BIND_ADDRESS = "0.0.0.0";
  public static final int DEFAULT_PORT = 25;
  public static final int DEFAULT_TIMEOUT_SECONDS = 60;
  public static final int DEFAULT_MAX_CONNECTIONS = 50;
  public static final int DEFAULT_MAX_MESSAGE_SIZE_BYTES = 102_400;

  /** The name this server gives itself: greeting and EHLO reply. Should match the MX record's target. */
  private String hostname;
  private String smtpBindAddress = DEFAULT_BIND_ADDRESS;
  private int smtpPort = DEFAULT_PORT;
  /** Every connection starts with a PROXY protocol v1 header, whose source address is then the client's. */
  private boolean smtpProxyProtocol;
  /** Idle timeout of a connection. */
  private int smtpTimeoutSeconds = DEFAULT_TIMEOUT_SECONDS;
  /** Simultaneous connections; any more are refused. */
  private int maxConnections = DEFAULT_MAX_CONNECTIONS;
  /** Recipient domains accepted, case-insensitive. Empty: any domain. */
  private List<String> acceptedDomains = new ArrayList<>();
  /** IP addresses and CIDR ranges allowed to connect, as for {@code trustedProxies}. Empty: anyone. */
  private List<String> allowedFrom = new ArrayList<>();
  /** Larger messages are refused. */
  private int maxMessageSizeBytes = DEFAULT_MAX_MESSAGE_SIZE_BYTES;
  /** Absent: no STARTTLS. */
  private TlsFiles tls;

  /** PEM files for STARTTLS. Relative paths are resolved against the config folder. */
  public static class TlsFiles {
    /** The certificate, optionally followed by its chain (certbot's fullchain.pem). */
    private String certFile;
    /** Optional: the chain, if not already in {@link #certFile} (certbot's chain.pem). */
    private String chainFile;
    /** Unencrypted PKCS#8 ("BEGIN PRIVATE KEY", certbot's privkey.pem). */
    private String keyFile;

    public TlsFiles() {}

    public TlsFiles(String certFile, String chainFile, String keyFile) {
      this.certFile = certFile;
      this.chainFile = chainFile;
      this.keyFile = keyFile;
    }

    public String getCertFile() {
      return certFile;
    }

    public String getChainFile() {
      return chainFile;
    }

    public String getKeyFile() {
      return keyFile;
    }
  }

  /** {@code path} as is if absolute, else against {@code configFolder}; null if blank. */
  public static File resolve(File configFolder, String path) {
    if (path == null || path.isBlank()) return null;
    File file = new File(path);
    return file.isAbsolute() ? file : new File(configFolder, path);
  }

  public String getHostname() {
    return hostname;
  }

  public void setHostname(String hostname) {
    this.hostname = hostname;
  }

  public String getSmtpBindAddress() {
    return smtpBindAddress;
  }

  public void setSmtpBindAddress(String smtpBindAddress) {
    this.smtpBindAddress = smtpBindAddress;
  }

  public int getSmtpPort() {
    return smtpPort;
  }

  public void setSmtpPort(int smtpPort) {
    this.smtpPort = smtpPort;
  }

  public boolean isSmtpProxyProtocol() {
    return smtpProxyProtocol;
  }

  public void setSmtpProxyProtocol(boolean smtpProxyProtocol) {
    this.smtpProxyProtocol = smtpProxyProtocol;
  }

  public int getSmtpTimeoutSeconds() {
    return smtpTimeoutSeconds;
  }

  public void setSmtpTimeoutSeconds(int smtpTimeoutSeconds) {
    this.smtpTimeoutSeconds = smtpTimeoutSeconds;
  }

  public int getMaxConnections() {
    return maxConnections;
  }

  public void setMaxConnections(int maxConnections) {
    this.maxConnections = maxConnections;
  }

  public List<String> getAcceptedDomains() {
    return acceptedDomains;
  }

  public void setAcceptedDomains(List<String> acceptedDomains) {
    this.acceptedDomains = acceptedDomains;
  }

  public List<String> getAllowedFrom() {
    return allowedFrom;
  }

  public void setAllowedFrom(List<String> allowedFrom) {
    this.allowedFrom = allowedFrom;
  }

  public int getMaxMessageSizeBytes() {
    return maxMessageSizeBytes;
  }

  public void setMaxMessageSizeBytes(int maxMessageSizeBytes) {
    this.maxMessageSizeBytes = maxMessageSizeBytes;
  }

  public TlsFiles getTls() {
    return tls;
  }

  public void setTls(TlsFiles tls) {
    this.tls = tls;
  }
}
