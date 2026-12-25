package net.pieroxy.nullbird.services;

import net.pieroxy.nullbird.config.MailInConfiguration;
import net.pieroxy.nullbird.mail.MailHandler;
import net.pieroxy.nullbird.mail.SmtpServer;
import net.pieroxy.nullbird.mail.TlsContextProvider;

import java.io.File;
import java.io.IOException;
import java.net.BindException;
import java.security.GeneralSecurityException;
import java.security.cert.X509Certificate;
import java.util.List;
import java.util.Locale;
import java.util.logging.Logger;

/**
 * The SMTP server receiving mail (see {@link MailInConfiguration}), started from config.json and
 * restarted when an admin changes it. A listener that can't start (port in use, unreadable
 * certificate) doesn't stop the rest of the server: the admin sees why.
 * <p>
 * Who the mail is for, and what becomes of it, is up to the {@link MailHandler} another service
 * sets: until then, senders are told to try again later.
 */
public class MailInService implements Service {
  private final static Logger LOGGER = Logger.getLogger(MailInService.class.getName());

  /**
   * For the admin.
   *
   * @param config        null: off.
   * @param port          the port listened on; 0 if not listening.
   * @param error         why it isn't listening, if it should be.
   * @param certSubject   the STARTTLS certificate's subject; null without STARTTLS.
   * @param certNotAfter  when it expires, in epoch millis.
   */
  public record Status(MailInConfiguration config, int port, String error, String certSubject, Long certNotAfter) {}

  private static final MailHandler NOT_READY = new MailHandler() {
    @Override
    public boolean knowsRecipient(String address) throws TryLaterException {
      throw new TryLaterException("This server is starting, try again later");
    }

    @Override
    public void deliver(ReceivedMail mail) throws IOException {
      throw new IOException("The server is starting");
    }
  };

  private volatile MailHandler handler = NOT_READY;
  /** To the handler set by then: the server may be listening already when it is. */
  private final MailHandler toHandler = new MailHandler() {
    @Override
    public boolean knowsRecipient(String address) throws TryLaterException {
      return handler.knowsRecipient(address);
    }

    @Override
    public void deliver(ReceivedMail mail) throws RefusedException, IOException {
      handler.deliver(mail);
    }
  };
  private SettingsService settings;
  private MailInConfiguration config;
  private SmtpServer server;
  private TlsContextProvider tls;
  private String error;

  /** To call from {@link Service#init}: what mail received from now on goes to. */
  public void setHandler(MailHandler handler) {
    this.handler = handler;
  }

  @Override
  public List<Class<? extends Service>> getDependencies() {
    return List.of(SettingsService.class);
  }

  @Override
  public void init(IServiceProvider serviceProvider) {
    settings = serviceProvider.getSettingsService();
  }

  @Override
  public synchronized void start() {
    config = settings.getConfig().getMailIn();
    if (config == null) return;
    error = listen(config);
    if (error != null) LOGGER.severe("Incoming mail is off: " + error);
  }

  @Override
  public synchronized void destroy() {
    stopListening();
  }

  /**
   * Stops listening, then listens with {@code wanted}. If that fails, listens again as before.
   *
   * @param wanted null: off.
   * @return why {@code wanted} couldn't be used, for the admin; null if it is.
   */
  public synchronized String configure(MailInConfiguration wanted) {
    MailInConfiguration previous = config;
    stopListening();
    if (wanted == null) {
      config = null;
      error = null;
      return null;
    }
    String failure = listen(wanted);
    if (failure == null) {
      config = wanted;
      error = null;
      return null;
    }
    if (previous != null) error = listen(previous);
    return failure;
  }

  /** The domain of the addresses mail is received at: the first accepted domain, else the host name. Null while off. */
  public synchronized String domain() {
    if (config == null) return null;
    List<String> domains = config.getAcceptedDomains();
    String domain = domains == null || domains.isEmpty() ? config.getHostname() : domains.get(0);
    return domain.trim().toLowerCase(Locale.ROOT);
  }

  public synchronized Status status() {
    X509Certificate cert = tls == null ? null : tls.certificate();
    return new Status(config, server == null ? 0 : server.getPort(), config == null ? null : error,
        cert == null ? null : cert.getSubjectX500Principal().getName(), cert == null ? null : cert.getNotAfter().getTime());
  }

  /** @return why it can't listen with {@code wanted}, null if it does. */
  private String listen(MailInConfiguration wanted) {
    String where = wanted.getSmtpBindAddress() + ":" + wanted.getSmtpPort();
    TlsContextProvider wantedTls = null;
    MailInConfiguration.TlsFiles files = wanted.getTls();
    if (files != null) {
      File configFolder = settings.getConfigFile().getAbsoluteFile().getParentFile();
      try {
        wantedTls = new TlsContextProvider(MailInConfiguration.resolve(configFolder, files.getCertFile()),
            MailInConfiguration.resolve(configFolder, files.getChainFile()), MailInConfiguration.resolve(configFolder, files.getKeyFile()));
      } catch (IOException | GeneralSecurityException e) {
        return "The STARTTLS certificate or key couldn't be loaded: " + e.getMessage();
      }
    }
    try {
      server = new SmtpServer(wanted, wantedTls, toHandler);
    } catch (BindException e) {
      boolean privileged = wanted.getSmtpPort() < 1024 && String.valueOf(e.getMessage()).contains("Permission denied");
      return "Can't listen on " + where + ": " + e.getMessage()
          + (privileged ? ". Ports below 1024 need root or the CAP_NET_BIND_SERVICE capability." : ".");
    } catch (IOException e) {
      return "Can't listen on " + where + ": " + e.getMessage();
    }
    tls = wantedTls;
    server.start();
    return null;
  }

  private void stopListening() {
    if (server != null) server.stop();
    server = null;
    tls = null;
  }
}
