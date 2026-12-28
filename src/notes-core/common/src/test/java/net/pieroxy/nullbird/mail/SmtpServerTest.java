package net.pieroxy.nullbird.mail;

import net.pieroxy.nullbird.config.MailInConfiguration;
import org.junit.After;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;
import java.io.BufferedReader;
import java.io.File;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.cert.X509Certificate;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

/** A real SMTP conversation over a socket, the handler recording what it gets. */
public class SmtpServerTest {
  private static final String KNOWN = "known@notes.test";

  @Rule
  public TemporaryFolder tmp = new TemporaryFolder();

  private SmtpServer server;
  private final List<MailHandler.ReceivedMail> received = new CopyOnWriteArrayList<>();
  /** What the next delivery throws, if anything. */
  private volatile Exception failure;

  private final MailHandler handler = new MailHandler() {
    @Override
    public boolean knowsRecipient(String address) {
      return address.equalsIgnoreCase(KNOWN);
    }

    @Override
    public void deliver(ReceivedMail mail) throws RefusedException, IOException {
      if (failure instanceof RefusedException refused) throw refused;
      if (failure instanceof IOException io) throw io;
      received.add(mail);
    }
  };

  @After
  public void tearDown() {
    if (server != null) server.stop();
  }

  private MailInConfiguration config(boolean proxyProtocol, List<String> allowedFrom) {
    MailInConfiguration config = new MailInConfiguration();
    config.setHostname("notes.test");
    config.setSmtpBindAddress("127.0.0.1");
    config.setSmtpPort(0);
    config.setSmtpTimeoutSeconds(5);
    config.setSmtpProxyProtocol(proxyProtocol);
    config.setAcceptedDomains(List.of("Notes.Test"));
    config.setAllowedFrom(allowedFrom);
    config.setMaxMessageSizeBytes(1000);
    return config;
  }

  private void start(MailInConfiguration config, boolean tls) throws Exception {
    TlsContextProvider provider = null;
    if (tls) {
      File cert = tmp.newFile("cert.pem");
      File key = tmp.newFile("key.pem");
      Files.copy(getClass().getResourceAsStream("/mail/test-cert.pem"), cert.toPath(), java.nio.file.StandardCopyOption.REPLACE_EXISTING);
      Files.copy(getClass().getResourceAsStream("/mail/test-key.pem"), key.toPath(), java.nio.file.StandardCopyOption.REPLACE_EXISTING);
      provider = new TlsContextProvider(cert, null, key);
    }
    server = new SmtpServer(config, provider, handler);
    server.start();
  }

  private void start() throws Exception {
    start(config(false, List.of()), true);
  }

  /** Up to the 354 of DATA, to {@link #KNOWN}. */
  private static void transaction(Client c) throws IOException {
    c.send("MAIL FROM:<sender@example.org>");
    c.expect("250");
    c.send("RCPT TO:<" + KNOWN + ">");
    c.expect("250");
    c.send("DATA");
    c.expect("354");
  }

  @Test
  public void deliversToAKnownRecipient() throws Exception {
    start();
    try (Client c = new Client()) {
      c.expect("220");
      c.send("EHLO client.example");
      List<String> ehlo = c.readMulti();
      assertTrue(ehlo.contains("250-SIZE 1000"));
      assertTrue(ehlo.toString(), ehlo.toString().contains("STARTTLS"));
      c.send("MAIL FROM:<sender@example.org> SIZE=200");
      c.expect("250");
      c.send("RCPT TO:<Known@NOTES.test>");
      c.expect("250");
      c.send("DATA");
      c.expect("354");
      c.send("Subject: Hello\r\n\r\n..leading dot\r\nbody\r\n.");
      c.expect("250");
      c.send("QUIT");
      c.expect("221");
    }

    assertEquals(1, received.size());
    MailHandler.ReceivedMail mail = received.get(0);
    assertEquals("127.0.0.1", mail.clientIp());
    assertEquals("client.example", mail.helo());
    assertEquals("sender@example.org", mail.mailFrom());
    assertEquals(List.of("Known@NOTES.test"), mail.recipients());
    assertEquals("Subject: Hello\r\n\r\n.leading dot\r\nbody\r\n", new String(mail.content(), StandardCharsets.UTF_8));
  }

  @Test
  public void refusesUnknownRecipientsAndOtherDomains() throws Exception {
    start();
    try (Client c = new Client()) {
      c.expect("220");
      c.send("HELO client.example");
      c.expect("250");
      c.send("MAIL FROM:<a@example.org>");
      c.expect("250");
      c.send("RCPT TO:<nobody@notes.test>");
      c.expect("550 5.1.1");
      c.send("RCPT TO:<" + KNOWN.replace("notes.test", "elsewhere.example") + ">");
      c.expect("550 5.7.1");
      c.send("DATA");
      c.expect("503");
    }
    assertTrue(received.isEmpty());
  }

  @Test
  public void refusesTooBigMessages() throws Exception {
    start();
    try (Client c = new Client()) {
      c.expect("220");
      c.send("EHLO client.example");
      c.readMulti();
      c.send("MAIL FROM:<a@example.org> SIZE=5000");
      c.expect("552");
      transaction(c);
      c.send("Subject: big\r\n\r\n" + "x".repeat(2000) + "\r\n.");
      c.expect("552");
      // The session is still usable afterwards.
      c.send("NOOP");
      c.expect("250");
    }
    assertTrue(received.isEmpty());
  }

  @Test
  public void aRefusalIsPermanentAFailureTemporary() throws Exception {
    start();
    try (Client c = new Client()) {
      c.expect("220");
      c.send("HELO client.example");
      c.expect("250");
      failure = new MailHandler.RefusedException("Nothing readable in it");
      transaction(c);
      c.send("Subject: x\r\n\r\nx\r\n.");
      c.expect("554 5.6.0 Nothing readable in it");
      failure = new IOException("disk full");
      transaction(c);
      c.send("Subject: x\r\n\r\nx\r\n.");
      c.expect("451");
    }
    assertTrue(received.isEmpty());
  }

  @Test
  public void startTlsForgetsTheEhlo() throws Exception {
    start();
    try (Client c = new Client()) {
      c.expect("220");
      c.send("EHLO client.example");
      c.readMulti();
      c.send("STARTTLS");
      c.expect("220");
      c.upgradeToTls();
      c.send("MAIL FROM:<a@example.org>");
      c.expect("503");
      c.send("EHLO client.example");
      List<String> ehlo = c.readMulti();
      assertFalse(ehlo.toString(), ehlo.toString().contains("STARTTLS"));
      transaction(c);
      c.send("Subject: x\r\n\r\nhello\r\n.");
      c.expect("250");
    }
    assertEquals(1, received.size());
  }

  @Test
  public void noStartTlsWithoutCertificate() throws Exception {
    start(config(false, List.of()), false);
    try (Client c = new Client()) {
      c.expect("220");
      c.send("EHLO client.example");
      assertFalse(c.readMulti().toString().contains("STARTTLS"));
      c.send("STARTTLS");
      c.expect("502");
    }
  }

  @Test
  public void onlyAllowedSendersMayConnect() throws Exception {
    start(config(false, List.of("10.0.0.0/8")), false);
    try (Client c = new Client()) {
      c.expect("554 5.7.1");
      assertNull("closed", c.readLine());
    }
  }

  @Test
  public void withTheProxyProtocolTheHeadersAddressIsTheClient() throws Exception {
    start(config(true, List.of("127.0.0.1/32")), false);
    try (Client c = new Client()) {
      c.send("PROXY TCP6 2001:db8::7 2001:db8::1 51234 25");
      c.expect("220");
      c.send("HELO client.example");
      c.expect("250");
      transaction(c);
      c.send("Subject: x\r\n\r\nhello\r\n.");
      c.expect("250");
    }
    assertEquals("2001:db8::7", received.get(0).clientIp());
  }

  @Test
  public void withTheProxyProtocolTheRelayingServerMustBeAllowed() throws Exception {
    start(config(true, List.of("10.0.0.0/8")), false);
    try (Client c = new Client()) {
      c.send("PROXY TCP4 10.0.0.5 10.0.0.1 51234 25");
      c.expect("554 5.7.1");
      assertNull("closed", c.readLine());
    }
  }

  @Test
  public void aClientHasALimitedNumberOfConnections() throws Exception {
    start();
    List<Client> clients = new ArrayList<>();
    try {
      for (int i = 0; i < SmtpServer.MAX_CONNECTIONS_PER_CLIENT; i++) {
        Client c = new Client();
        clients.add(c);
        c.expect("220");
      }
      try (Client c = new Client()) {
        c.expect("421 4.7.0");
        assertNull("closed", c.readLine());
      }
      clients.remove(0).close();
      // The server frees the slot once it notices the close: retried until it has.
      for (int attempt = 0; ; attempt++) {
        try (Client c = new Client()) {
          String line = c.readLine();
          if (line.startsWith("220 ")) break;
          assertTrue("Got: " + line, line.startsWith("421 ") && attempt < 20);
        }
        Thread.sleep(100);
      }
    } finally {
      for (Client c : clients) c.close();
    }
  }

  @Test
  public void aConnectionIsClosedAtTheDeadlineEvenIfActive() throws Exception {
    server = new SmtpServer(config(false, List.of()), null, handler, 1500);
    server.start();
    try (Client c = new Client()) {
      c.expect("220");
      long start = System.currentTimeMillis();
      String line = null;
      // A NOOP every 300 ms: each read well within the 5 s timeout.
      while (System.currentTimeMillis() - start < 4000) {
        c.send("NOOP");
        line = c.readLine();
        if (line == null) break;
        Thread.sleep(300);
      }
      assertNull("closed at the deadline", line);
    } catch (java.net.SocketException e) {
      // The send after the close may fail instead: closed too.
    }
  }

  @Test
  public void stoppingClosesTheConnectionsInProgress() throws Exception {
    start();
    try (Client c = new Client()) {
      c.expect("220");
      server.stop();
      assertNull(c.readLine());
    }
  }

  /** A bare-bones SMTP client: one command or reply line at a time. */
  private class Client implements AutoCloseable {
    private Socket socket;
    private BufferedReader in;
    private OutputStream out;

    Client() throws IOException {
      socket = new Socket("127.0.0.1", server.getPort());
      socket.setSoTimeout(5000);
      in = new BufferedReader(new InputStreamReader(socket.getInputStream(), StandardCharsets.UTF_8));
      out = socket.getOutputStream();
    }

    void send(String line) throws IOException {
      out.write((line + "\r\n").getBytes(StandardCharsets.UTF_8));
      out.flush();
    }

    String readLine() throws IOException {
      try {
        return in.readLine();
      } catch (java.net.SocketException e) {
        return null; // Reset by the server's close.
      }
    }

    /** @param prefix the code, optionally with the start of the enhanced status code. */
    void expect(String prefix) throws IOException {
      String line = in.readLine();
      assertTrue("Expected " + prefix + ", got: " + line, line != null && (line.equals(prefix) || line.startsWith(prefix + " ")));
    }

    List<String> readMulti() throws IOException {
      List<String> lines = new ArrayList<>();
      String line;
      do {
        line = in.readLine();
        lines.add(line);
      } while (line != null && line.length() > 3 && line.charAt(3) == '-');
      return lines;
    }

    void upgradeToTls() throws Exception {
      SSLContext ctx = SSLContext.getInstance("TLS");
      ctx.init(null, new TrustManager[]{new X509TrustManager() {
        public void checkClientTrusted(X509Certificate[] chain, String authType) {}

        public void checkServerTrusted(X509Certificate[] chain, String authType) {}

        public X509Certificate[] getAcceptedIssuers() {
          return new X509Certificate[0];
        }
      }}, null);
      SSLSocket ssl = (SSLSocket) ctx.getSocketFactory().createSocket(socket, "localhost", socket.getPort(), true);
      ssl.startHandshake();
      socket = ssl;
      in = new BufferedReader(new InputStreamReader(ssl.getInputStream(), StandardCharsets.UTF_8));
      out = ssl.getOutputStream();
    }

    @Override
    public void close() throws IOException {
      socket.close();
    }
  }
}
