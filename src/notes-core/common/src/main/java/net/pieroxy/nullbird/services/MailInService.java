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
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.logging.Logger;

/**
 * The SMTP server receiving mail (see {@link MailInConfiguration}), started from config.json and
 * restarted when an admin changes it. A listener that can't start (port in use, unreadable
 * certificate) doesn't stop the rest of the server: the admin sees why.
 * <p>
 * Who the mail is for, and what becomes of it, is up to the {@link MailHandler}s the apps add:
 * until every service is started, senders are told to try again later.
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

  /** One per app: each recipient is one app's, its address unique to it. */
  private final List<MailHandler> handlers = new CopyOnWriteArrayList<>();
  /** Every app's handler is there: before, a recipient unknown may be the next one's. */
  private volatile boolean ready;
  /** To the handlers there by then: the server may be listening already when they are. */
  private final MailHandler toHandlers = new MailHandler() {
    @Override
    public boolean knowsRecipient(String address) throws TryLaterException {
      if (!ready) throw new TryLaterException("This server is starting, try again later");
      return handlerOf(address) != null;
    }

    /** To each handler, its recipients: one deleted since RCPT TO is none's. */
    @Override
    public void deliver(ReceivedMail mail) throws RefusedException, IOException {
      if (!ready) throw new IOException("The server is starting");
      Map<MailHandler, List<String>> recipients = new LinkedHashMap<>();
      for (String recipient : mail.recipients()) {
        handlers.stream().filter(h -> knows(h, recipient)).findFirst()
            .ifPresent(handler -> recipients.computeIfAbsent(handler, h -> new ArrayList<>()).add(recipient));
      }
      for (Map.Entry<MailHandler, List<String>> each : recipients.entrySet()) {
        each.getKey().deliver(new ReceivedMail(mail.clientIp(), mail.helo(), mail.mailFrom(), each.getValue(), mail.content()));
      }
    }
  };

  /** @throws TryLaterException from the handler knowing it. */
  private MailHandler handlerOf(String address) throws MailHandler.TryLaterException {
    for (MailHandler handler : handlers) if (handler.knowsRecipient(address)) return handler;
    return null;
  }

  /** Over its limit since RCPT TO, it still knows it: accepted then, delivered now. */
  private static boolean knows(MailHandler handler, String address) {
    try {
      return handler.knowsRecipient(address);
    } catch (MailHandler.TryLaterException e) {
      return true;
    }
  }

  private SettingsService settings;
  private MailInConfiguration config;
  private SmtpServer server;
  private TlsContextProvider tls;
  private String error;

  /** To call from {@link Service#init}: one of the apps that mail received goes to. */
  public void addHandler(MailHandler handler) {
    handlers.add(handler);
  }

  @Override
  public void allStarted() {
    ready = true;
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
      server = new SmtpServer(wanted, wantedTls, toHandlers);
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
