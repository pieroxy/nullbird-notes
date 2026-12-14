package net.pieroxy.notes.api.implementations.admin;

import net.pieroxy.notes.api.metadata.AbstractAdminEndpoint;
import net.pieroxy.notes.api.metadata.ApiMethod;
import net.pieroxy.notes.api.metadata.AuthenticatedApiInput;
import net.pieroxy.notes.api.metadata.Endpoint;
import net.pieroxy.notes.api.metadata.Required;
import net.pieroxy.notes.api.metadata.TypeScriptType;
import net.pieroxy.notes.config.MailInConfiguration;
import net.pieroxy.notes.services.IServiceProvider;

import java.io.File;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** config.json's incoming mail settings, as saved. */
@Endpoint(method = ApiMethod.GET)
public class AdminMailInApi extends AbstractAdminEndpoint<AdminMailInApiInput, AdminMailIn> {
  public AdminMailInApi(IServiceProvider serviceProvider) {
    super(serviceProvider);
  }

  @Override
  public AdminMailIn processAdmin(AdminMailInApiInput input) throws Exception {
    var settings = serviceProvider.getSettingsService();
    return AdminMailIn.of(settings.readSavedConfig().getMailIn(), settings.getConfigFile().getAbsoluteFile().getParentFile());
  }
}

/**
 * Defaults filled in.
 *
 * @param active       "mailIn" is in config.json; the other values are the defaults if not.
 * @param certFile     "": no STARTTLS. The TLS paths are as saved: relative ones are against {@code configFolder}.
 * @param chainFile    "": the chain, if any, is in the certificate file.
 * @param configFolder where config.json is.
 */
@TypeScriptType
record AdminMailIn(@Required boolean active, @Required String hostname, @Required String smtpBindAddress, @Required int smtpPort,
                   @Required boolean smtpProxyProtocol, @Required int smtpTimeoutSeconds, @Required int maxConnections,
                   @Required List<String> acceptedDomains, @Required List<String> allowedFrom, @Required int maxMessageSizeBytes,
                   @Required String certFile, @Required String chainFile, @Required String keyFile, @Required String configFolder) {
  static AdminMailIn of(MailInConfiguration mail, File configFolder) {
    boolean active = mail != null;
    if (mail == null) mail = new MailInConfiguration();
    MailInConfiguration.TlsFiles tls = mail.getTls() == null ? new MailInConfiguration.TlsFiles() : mail.getTls();
    return new AdminMailIn(active, blankIfNull(mail.getHostname()), blankIfNull(mail.getSmtpBindAddress()), mail.getSmtpPort(),
        mail.isSmtpProxyProtocol(), mail.getSmtpTimeoutSeconds(), mail.getMaxConnections(), listOrEmpty(mail.getAcceptedDomains()),
        listOrEmpty(mail.getAllowedFrom()), mail.getMaxMessageSizeBytes(), blankIfNull(tls.getCertFile()), blankIfNull(tls.getChainFile()),
        blankIfNull(tls.getKeyFile()), configFolder.getPath());
  }

  /** The settings, by config.json name, for logging what changed. */
  Map<String, Object> settings() {
    Map<String, Object> values = new LinkedHashMap<>();
    values.put("hostname", hostname);
    values.put("smtpBindAddress", smtpBindAddress);
    values.put("smtpPort", smtpPort);
    values.put("smtpProxyProtocol", smtpProxyProtocol);
    values.put("smtpTimeoutSeconds", smtpTimeoutSeconds);
    values.put("maxConnections", maxConnections);
    values.put("acceptedDomains", acceptedDomains);
    values.put("allowedFrom", allowedFrom);
    values.put("maxMessageSizeBytes", maxMessageSizeBytes);
    values.put("tls.certFile", certFile);
    values.put("tls.chainFile", chainFile);
    values.put("tls.keyFile", keyFile);
    return values;
  }

  private static String blankIfNull(String value) {
    return value == null ? "" : value.trim();
  }

  private static List<String> listOrEmpty(List<String> values) {
    return values == null ? List.of() : List.copyOf(values);
  }
}

@TypeScriptType
class AdminMailInApiInput extends AuthenticatedApiInput {
}
