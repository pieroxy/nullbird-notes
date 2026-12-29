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
import java.util.ArrayList;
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

  /** Not refused for good: the mail would bounce if it came while the server starts, for an app not there yet. */
  @Test
  public void untilEveryServiceIsStartedSendersAreToldToTryAgainLater() throws IOException {
    mailIn.addHandler(handler("someone@example.com", new ArrayList<>()));
    String reply = reply();
    assertTrue(reply, reply.startsWith("450 "));
  }

  @Test
  public void aHandlerAddedWhileListeningGetsTheMail() throws IOException {
    mailIn.addHandler(handler("someone@example.com", new ArrayList<>()));
    mailIn.allStarted();
    assertEquals("250 2.1.5 OK", reply());
  }

  @Test
  public void eachHandlerGetsItsOwnRecipients() throws Exception {
    List<List<String>> notes = new ArrayList<>();
    List<List<String>> tasks = new ArrayList<>();
    mailIn.addHandler(handler("note@example.com", notes));
    mailIn.addHandler(handler("task@example.com", tasks));
    mailIn.allStarted();
    try (Socket socket = new Socket("127.0.0.1", mailIn.status().port())) {
      socket.setSoTimeout(5000);
      BufferedReader in = new BufferedReader(new InputStreamReader(socket.getInputStream(), StandardCharsets.US_ASCII));
      in.readLine();
      for (String command : List.of("HELO test", "MAIL FROM:<a@example.org>", "RCPT TO:<note@example.com>", "RCPT TO:<task@example.com>",
          "RCPT TO:<nobody@example.com>", "DATA", "Subject: x\r\n\r\nhello\r\n.")) {
        socket.getOutputStream().write((command + "\r\n").getBytes(StandardCharsets.US_ASCII));
        in.readLine();
      }
    }
    assertEquals(List.of(List.of("note@example.com")), notes);
    assertEquals(List.of(List.of("task@example.com")), tasks);
  }

  /** Knows {@code address} alone, and records the recipients of each mail. */
  private static MailHandler handler(String address, List<List<String>> received) {
    return new MailHandler() {
      @Override
      public boolean knowsRecipient(String recipient) {
        return recipient.equals(address);
      }

      @Override
      public void deliver(ReceivedMail mail) {
        received.add(mail.recipients());
      }
    };
  }
}
