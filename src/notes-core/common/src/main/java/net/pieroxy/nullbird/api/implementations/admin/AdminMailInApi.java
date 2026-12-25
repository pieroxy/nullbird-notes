package net.pieroxy.nullbird.api.implementations.admin;

import net.pieroxy.nullbird.api.metadata.AbstractAdminEndpoint;
import net.pieroxy.nullbird.api.metadata.ApiMethod;
import net.pieroxy.nullbird.api.metadata.AuthenticatedApiInput;
import net.pieroxy.nullbird.api.metadata.Endpoint;
import net.pieroxy.nullbird.api.metadata.Required;
import net.pieroxy.nullbird.api.metadata.TypeScriptType;
import net.pieroxy.nullbird.config.MailInConfiguration;
import net.pieroxy.nullbird.services.MailInService;
import net.pieroxy.nullbird.services.IServiceProvider;

import java.io.File;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** config.json's incoming mail settings, as saved, and how the listener is doing. */
@Endpoint(method = ApiMethod.GET)
public class AdminMailInApi extends AbstractAdminEndpoint<AdminMailInApiInput, AdminMailIn> {
  public AdminMailInApi(IServiceProvider serviceProvider) {
    super(serviceProvider);
  }

  @Override
  public AdminMailIn processAdmin(AdminMailInApiInput input) throws Exception {
    var settings = serviceProvider.getSettingsService();
    File configFolder = settings.getConfigFile().getAbsoluteFile().getParentFile();
    return AdminMailIn.of(settings.readSavedConfig().getMailIn(), configFolder, serviceProvider.getMailInService().status());
  }
}

/**
 * Defaults filled in.
 *
 * @param active       "mailIn" is in config.json; the other values are the defaults if not.
 * @param certFile     "": no STARTTLS. The TLS paths are as saved: relative ones are against {@code configFolder}.
 * @param chainFile    "": the chain, if any, is in the certificate file.
 * @param configFolder where config.json is.
 * @param port         the port listened on; 0 if not listening.
 * @param error        why it isn't listening, while active.
 * @param certSubject  the STARTTLS certificate's subject, if it's listening with STARTTLS.
 * @param certNotAfter when that certificate expires, in epoch millis.
 */
@TypeScriptType
record AdminMailIn(@Required boolean active, @Required String hostname, @Required String smtpBindAddress, @Required int smtpPort,
                   @Required boolean smtpProxyProtocol, @Required int smtpTimeoutSeconds, @Required int maxConnections,
                   @Required List<String> acceptedDomains, @Required List<String> allowedFrom, @Required int maxMessageSizeBytes,
                   @Required String certFile, @Required String chainFile, @Required String keyFile, @Required String configFolder,
                   @Required int port, String error, String certSubject, Long certNotAfter) {
  /** @param status null: only the settings are of interest. */
  static AdminMailIn of(MailInConfiguration mail, File configFolder, MailInService.Status status) {
    boolean active = mail != null;
    if (mail == null) mail = new MailInConfiguration();
    MailInConfiguration.TlsFiles tls = mail.getTls() == null ? new MailInConfiguration.TlsFiles() : mail.getTls();
    return new AdminMailIn(active, blankIfNull(mail.getHostname()), blankIfNull(mail.getSmtpBindAddress()), mail.getSmtpPort(),
        mail.isSmtpProxyProtocol(), mail.getSmtpTimeoutSeconds(), mail.getMaxConnections(), listOrEmpty(mail.getAcceptedDomains()),
        listOrEmpty(mail.getAllowedFrom()), mail.getMaxMessageSizeBytes(), blankIfNull(tls.getCertFile()), blankIfNull(tls.getChainFile()),
        blankIfNull(tls.getKeyFile()), configFolder.getPath(), status == null ? 0 : status.port(), status == null ? null : status.error(),
        status == null ? null : status.certSubject(), status == null ? null : status.certNotAfter());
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
