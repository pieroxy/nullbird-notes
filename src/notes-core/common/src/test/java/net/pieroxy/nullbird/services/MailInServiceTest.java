package net.pieroxy.nullbird.services;

import net.pieroxy.nullbird.config.Configuration;
import net.pieroxy.nullbird.config.MailInConfiguration;
import net.pieroxy.nullbird.mail.MailHandler;
import org.junit.After;
import org.junit.Before;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

import java.io.BufferedReader;
import java.io.File;
import java.io.IOException;
import java.io.InputStreamReader;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.List;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

/** Who gets the mail: see MailToNoteApiTest for what Notes does with it. */
public class MailInServiceTest {
  @Rule
  public TemporaryFolder tmp = new TemporaryFolder();

  private final MailInService mailIn = new MailInService();

  @Before
  public void setUp() {
    SettingsService settings = new SettingsService(new Configuration(), new File(tmp.getRoot(), "credentials.json"), tmp.getRoot());
    mailIn.init(new ServiceProvider(settings, mailIn).scopedFor(mailIn));
    MailInConfiguration config = new MailInConfiguration();
    config.setHostname("mx.example.com");
    config.setSmtpBindAddress("127.0.0.1");
    config.setSmtpPort(0);
    config.setAcceptedDomains(List.of("example.com"));
    assertNull(mailIn.configure(config));
  }

  @After
  public void tearDown() {
    mailIn.destroy();
  }

  /** The server's reply to {@code RCPT TO:<someone@example.com>}. */
  private String reply() throws IOException {
    try (Socket socket = new Socket("127.0.0.1", mailIn.status().port())) {
      socket.setSoTimeout(5000);
      BufferedReader in = new BufferedReader(new InputStreamReader(socket.getInputStream(), StandardCharsets.US_ASCII));
      in.readLine();
      String reply = "";
      for (String command : List.of("HELO test", "MAIL FROM:<a@example.org>", "RCPT TO:<someone@example.com>")) {
        socket.getOutputStream().write((command + "\r\n").getBytes(StandardCharsets.US_ASCII));
        reply = in.readLine();
      }
      return reply;
    }
  }

  /** Not refused for good: the mail would bounce if it came while the server starts. */
  @Test
  public void withoutAHandlerYetSendersAreToldToTryAgainLater() throws IOException {
    String reply = reply();
    assertTrue(reply, reply.startsWith("450 "));
  }

  @Test
  public void aHandlerSetWhileListeningGetsTheMail() throws IOException {
    mailIn.setHandler(new MailHandler() {
      @Override
      public boolean knowsRecipient(String address) {
        return address.equals("someone@example.com");
      }

      @Override
      public void deliver(ReceivedMail mail) {}
    });

    assertEquals("250 2.1.5 OK", reply());
  }
}
