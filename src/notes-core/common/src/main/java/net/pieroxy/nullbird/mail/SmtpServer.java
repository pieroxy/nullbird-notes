package net.pieroxy.nullbird.mail;

import net.pieroxy.nullbird.config.MailInConfiguration;
import net.pieroxy.nullbird.webserver.TrustedProxies;

import java.io.IOException;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketException;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.SynchronousQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.logging.Level;
import java.util.logging.Logger;
import java.util.stream.Collectors;

/**
 * Accepts SMTP connections, one {@link SmtpSession} thread each, up to {@code maxConnections} at
 * once and {@link #MAX_CONNECTIONS_PER_CLIENT} per client. A connection is closed after
 * {@link #SESSION_DEADLINE_MS}, however active: the timeout only bounds each read, which a client
 * sending a byte now and then never hits. {@link #stop()} closes the connections in progress too,
 * and returns once the port is free.
 * <p>
 * Copied from MOM's smtp-sink-core: a fix here likely applies there.
 */
public class SmtpServer {
  private final static Logger LOGGER = Logger.getLogger(SmtpServer.class.getName());
  /** Far more than it takes: only so that stopping can't hang. */
  private final static long STOP_TIMEOUT_MS = 5000;
  /** A robot's or a forward's single small message takes a second or two. */
  final static long SESSION_DEADLINE_MS = 60_000;
  /** So that one client can't hold all of maxConnections. */
  final static int MAX_CONNECTIONS_PER_CLIENT = 5;

  private final MailInConfiguration config;
  private final Set<String> acceptedDomains;
  private final TrustedProxies allowedFrom;
  private final TlsContextProvider tls;
  private final MailHandler handler;
  private final ServerSocket serverSocket;
  private final ThreadPoolExecutor sessions;
  private final Thread acceptThread;
  private final ScheduledExecutorService deadlines;
  private final long sessionDeadlineMs;
  private final ClientLimit clientLimit = new ClientLimit(MAX_CONNECTIONS_PER_CLIENT);
  private final Set<Socket> open = ConcurrentHashMap.newKeySet();

  /**
   * Binds the port right away: a port in use or forbidden fails here.
   *
   * @param config checked already (see ConfigValidation).
   * @param tls    null: no STARTTLS.
   */
  public SmtpServer(MailInConfiguration config, TlsContextProvider tls, MailHandler handler) throws IOException {
    this(config, tls, handler, SESSION_DEADLINE_MS);
  }

  SmtpServer(MailInConfiguration config, TlsContextProvider tls, MailHandler handler, long sessionDeadlineMs) throws IOException {
    this.config = config;
    this.sessionDeadlineMs = sessionDeadlineMs;
    this.acceptedDomains = config.getAcceptedDomains() == null ? Set.of()
        : config.getAcceptedDomains().stream().map(d -> d.trim().toLowerCase(Locale.ROOT)).collect(Collectors.toUnmodifiableSet());
    this.allowedFrom = TrustedProxies.parse(config.getAllowedFrom(), "Allowed sender");
    this.tls = tls;
    this.handler = handler;
    this.serverSocket = new ServerSocket();
    try {
      this.serverSocket.setReuseAddress(true);
      this.serverSocket.bind(new InetSocketAddress(InetAddress.getByName(config.getSmtpBindAddress()), config.getSmtpPort()));
    } catch (IOException e) {
      serverSocket.close();
      throw e;
    }
    AtomicInteger counter = new AtomicInteger();
    // No queue: a connection beyond maxConnections is refused right away rather than left waiting.
    this.sessions = new ThreadPoolExecutor(0, config.getMaxConnections(), 60, TimeUnit.SECONDS, new SynchronousQueue<>(), r -> {
      Thread thread = new Thread(r, "smtp-session-" + counter.incrementAndGet());
      thread.setDaemon(true);
      return thread;
    });
    this.acceptThread = new Thread(this::acceptLoop, "smtp-accept");
    this.acceptThread.setDaemon(true);
    this.deadlines = Executors.newSingleThreadScheduledExecutor(r -> {
      Thread thread = new Thread(r, "smtp-deadlines");
      thread.setDaemon(true);
      return thread;
    });
  }

  /** The actual port listened on (useful when configured as 0). */
  public int getPort() {
    return serverSocket.getLocalPort();
  }

  public void start() {
    acceptThread.start();
    LOGGER.info("SMTP listening on " + config.getSmtpBindAddress() + ":" + getPort()
        + (tls == null ? " (no STARTTLS)" : " (STARTTLS)") + (config.isSmtpProxyProtocol() ? " expecting PROXY protocol" : ""));
  }

  public void stop() {
    try {
      serverSocket.close();
    } catch (IOException ignored) {
      // Closing anyway.
    }
    // The accept in progress holds the port until it returns: listening again would fail until then.
    try {
      acceptThread.join(STOP_TIMEOUT_MS);
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
    }
    sessions.shutdownNow();
    deadlines.shutdownNow();
    // A session blocked reading isn't interrupted by shutdownNow: closing its socket ends it.
    for (Socket socket : open) close(socket);
  }

  private void acceptLoop() {
    while (!serverSocket.isClosed()) {
      Socket socket;
      try {
        socket = serverSocket.accept();
      } catch (SocketException e) {
        return; // Closed by stop().
      } catch (IOException e) {
        LOGGER.log(Level.WARNING, "SMTP accept failed", e);
        continue;
      }
      try {
        open.add(socket);
        SmtpSession session = new SmtpSession(socket, config, acceptedDomains, allowedFrom, tls, handler, clientLimit);
        sessions.execute(() -> {
          // Closing the plain socket ends a blocked read, after STARTTLS too.
          ScheduledFuture<?> deadline = deadlines.schedule(() -> {
            LOGGER.info("[" + socket.getInetAddress().getHostAddress() + "] Closed: connection open for " + sessionDeadlineMs / 1000 + " s");
            close(socket);
          }, sessionDeadlineMs, TimeUnit.MILLISECONDS);
          try {
            session.run();
          } finally {
            deadline.cancel(false);
            open.remove(socket);
          }
        });
      } catch (RejectedExecutionException e) {
        open.remove(socket);
        refuse(socket);
      }
    }
  }

  private static void close(Socket socket) {
    try {
      socket.close();
    } catch (IOException ignored) {
      // Closing anyway.
    }
  }

  private void refuse(Socket socket) {
    LOGGER.info("[" + socket.getInetAddress().getHostAddress() + "] Refused: already " + config.getMaxConnections() + " connections");
    try (socket; OutputStream out = socket.getOutputStream()) {
      out.write(("421 4.3.2 " + config.getHostname() + " Too many connections, try again later\r\n").getBytes(StandardCharsets.US_ASCII));
    } catch (IOException ignored) {
      // The client went away already.
    }
  }
}
