package net.pieroxy.nullbird.api.implementations.admin;

import com.google.gson.Gson;
import net.pieroxy.nullbird.api.metadata.AbstractAdminEndpoint;
import net.pieroxy.nullbird.api.metadata.ApiMethod;
import net.pieroxy.nullbird.api.metadata.AuthenticatedApiInput;
import net.pieroxy.nullbird.api.metadata.Endpoint;
import net.pieroxy.nullbird.api.metadata.Required;
import net.pieroxy.nullbird.api.metadata.TypeScriptType;
import net.pieroxy.nullbird.config.ConfigValidation;
import net.pieroxy.nullbird.config.MailInConfiguration;
import net.pieroxy.nullbird.services.IServiceProvider;
import net.pieroxy.nullbird.services.MailInService;

import java.io.File;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.logging.Logger;

/**
 * Activates incoming mail, or changes its settings: checked, then used to listen, and only then
 * written to config.json's "mailIn". Settings it can't listen with are refused, and the previous ones stay.
 */
@Endpoint(method = ApiMethod.POST)
public class AdminSaveMailInApi extends AbstractAdminEndpoint<AdminSaveMailInApiInput, AdminResult> {
  private final static Logger LOGGER = Logger.getLogger(AdminSaveMailInApi.class.getName());

  public AdminSaveMailInApi(IServiceProvider serviceProvider) {
    super(serviceProvider);
  }

  @Override
  public AdminResult processAdmin(AdminSaveMailInApiInput input) throws Exception {
    String who = "Admin \"" + input.getUsername() + "\" from " + input.getClientAddress();
    var settings = serviceProvider.getSettingsService();
    File configFolder = settings.getConfigFile().getAbsoluteFile().getParentFile();
    MailInConfiguration saved = settings.readSavedConfig().getMailIn();

    MailInConfiguration wanted = new MailInConfiguration();
    wanted.setHostname(trimmed(input.getHostname()));
    String bindAddress = trimmed(input.getSmtpBindAddress());
    wanted.setSmtpBindAddress(bindAddress.isEmpty() ? MailInConfiguration.DEFAULT_BIND_ADDRESS : bindAddress);
    wanted.setSmtpPort(input.getSmtpPort());
    wanted.setSmtpProxyProtocol(input.isSmtpProxyProtocol());
    wanted.setSmtpTimeoutSeconds(input.getSmtpTimeoutSeconds());
    wanted.setMaxConnections(input.getMaxConnections());
    wanted.setAcceptedDomains(lines(input.getAcceptedDomains()).stream().map(d -> d.toLowerCase(Locale.ROOT)).distinct().toList());
    wanted.setAllowedFrom(lines(input.getAllowedFrom()));
    wanted.setMaxMessageSizeBytes(input.getMaxMessageSizeBytes());
    String certFile = trimmed(input.getCertFile());
    String chainFile = trimmed(input.getChainFile());
    String keyFile = trimmed(input.getKeyFile());
    if (!certFile.isEmpty() || !chainFile.isEmpty() || !keyFile.isEmpty()) {
      wanted.setTls(new MailInConfiguration.TlsFiles(nullIfEmpty(certFile), nullIfEmpty(chainFile), nullIfEmpty(keyFile)));
    }
    try {
      ConfigValidation.validate(wanted, configFolder);
    } catch (IllegalArgumentException e) {
      LOGGER.info(who + " was refused changing the incoming mail settings: " + AbstractUserChangeEndpoint.printable(e.getMessage()));
      return AdminResult.refused(e.getMessage());
    }

    Map<String, Object> before = AdminMailIn.of(saved, configFolder, null).settings();
    Map<String, Object> after = AdminMailIn.of(wanted, configFolder, null).settings();
    List<String> changes = new ArrayList<>();
    after.forEach((name, value) -> {
      if (saved == null || !Objects.equals(before.get(name), value)) changes.add(name + " " + (saved == null ? "" : before.get(name) + " → ") + value);
    });
    MailInService mailIn = serviceProvider.getMailInService();
    // Unchanged but not listening: trying again is what the admin wants.
    if (saved != null && changes.isEmpty() && mailIn.status().port() != 0) return AdminResult.done();
    String failure = mailIn.configure(wanted);
    if (failure != null) {
      LOGGER.info(who + " was refused changing the incoming mail settings: " + AbstractUserChangeEndpoint.printable(failure));
      return AdminResult.refused(failure);
    }

    settings.updateSavedConfig(json -> json.add("mailIn", new Gson().toJsonTree(wanted)));
    LOGGER.info(who + (saved == null ? " activated incoming mail: " : " changed the incoming mail settings: ")
        + AbstractUserChangeEndpoint.printable(String.join(", ", changes)));
    return AdminResult.done();
  }

  private static String trimmed(String value) {
    return value == null ? "" : value.trim();
  }

  private static String nullIfEmpty(String value) {
    return value.isEmpty() ? null : value;
  }

  private static List<String> lines(List<String> values) {
    if (values == null) return List.of();
    return values.stream().map(AdminSaveMailInApi::trimmed).filter(v -> !v.isEmpty()).toList();
  }
}

/** The settings of config.json's "mailIn", the TLS files flattened. */
@TypeScriptType
class AdminSaveMailInApiInput extends AuthenticatedApiInput {
  @Required
  private String hostname;
  /** Blank: all interfaces. */
  @Required
  private String smtpBindAddress;
  @Required
  private int smtpPort;
  @Required
  private boolean smtpProxyProtocol;
  @Required
  private int smtpTimeoutSeconds;
  @Required
  private int maxConnections;
  /** Empty: any domain. */
  @Required
  private List<String> acceptedDomains;
  /** Empty: anyone. */
  @Required
  private List<String> allowedFrom;
  @Required
  private int maxMessageSizeBytes;
  /** The three blank: no STARTTLS. */
  @Required
  private String certFile;
  @Required
  private String chainFile;
  @Required
  private String keyFile;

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

  public String getCertFile() {
    return certFile;
  }

  public void setCertFile(String certFile) {
    this.certFile = certFile;
  }

  public String getChainFile() {
    return chainFile;
  }

  public void setChainFile(String chainFile) {
    this.chainFile = chainFile;
  }

  public String getKeyFile() {
    return keyFile;
  }

  public void setKeyFile(String keyFile) {
    this.keyFile = keyFile;
  }
}
