package net.pieroxy.nullbird.mail;


import org.junit.Test;

import java.nio.charset.StandardCharsets;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;

public class MailNoteTest {
  private static MailNote note(String... lines) throws MailHandler.RefusedException {
    return MailNote.of((String.join("\r\n", lines) + "\r\n").getBytes(StandardCharsets.ISO_8859_1));
  }

  @Test
  public void plainTextIsAPlainNoteTitledByItsSubject() throws Exception {
    MailNote note = note("From: a@example.org", "Subject: =?UTF-8?B?Q2Fmw6kgKiBjcm9pc3NhbnRz?=", "Content-Type: text/plain; charset=UTF-8",
        "", "Two *croissants*", "# not a heading");
    assertFalse(note.markdown());
    assertEquals("Café * croissants\n\nTwo *croissants*\n# not a heading", note.text());
  }

  @Test
  public void withoutSubjectTheBodyComesFirst() throws Exception {
    assertEquals("Hello", note("From: a@example.org", "", "Hello").text());
  }

  @Test
  public void htmlIsPreferredAndMakesAMarkdownNote() throws Exception {
    MailNote note = note("Subject: Weekly *news*", "MIME-Version: 1.0", "Content-Type: multipart/alternative; boundary=\"b\"", "",
        "--b", "Content-Type: text/plain; charset=UTF-8", "", "Hello in plain text",
        "--b", "Content-Type: text/html; charset=ISO-8859-1", "Content-Transfer-Encoding: quoted-printable", "",
        "<p>Caf=E9 <b>bold</b></p>",
        "--b--");
    assertTrue(note.markdown());
    assertEquals("# Weekly \\*news\\*\n\nCafé **bold**", note.text());
  }

  @Test
  public void aSubjectIsEscapedOnlyWhereItCouldMakeMarkdown() throws Exception {
    assertEquals("# [URGENT] Invoice \\[1\\](x)", note("Subject: [URGENT] Invoice [1](x)", "Content-Type: text/html", "", "").text());
  }

  @Test
  public void attachmentsAndImagesAreCounted() throws Exception {
    MailNote note = note("Subject: Report", "MIME-Version: 1.0", "Content-Type: multipart/mixed; boundary=\"m\"", "",
        "--m", "Content-Type: multipart/related; boundary=\"r\"", "",
        "--r", "Content-Type: text/html", "", "<p>See <img src=\"cid:logo\"></p>",
        "--r", "Content-Type: image/png", "Content-ID: <logo>", "Content-Transfer-Encoding: base64", "", "iVBORw0KGgo=",
        "--r--",
        "--m", "Content-Type: application/pdf; name=\"report.pdf\"", "Content-Disposition: attachment; filename=\"report.pdf\"",
        "Content-Transfer-Encoding: base64", "", "JVBERi0=",
        "--m--");
    assertEquals("# Report\n\nSee\n\n*2 attachments left out*", note.text());
  }

  @Test
  public void plainTextNextToHtmlIsEscaped() throws Exception {
    MailNote note = note("MIME-Version: 1.0", "Content-Type: multipart/mixed; boundary=\"m\"", "",
        "--m", "Content-Type: text/html", "", "<p><i>One</i></p>",
        "--m", "Content-Type: text/plain", "", "- two_",
        "--m", "Content-Type: text/plain", "Content-Disposition: attachment; filename=\"notes.txt\"", "", "three",
        "--m--");
    assertEquals("*One*\n\n\\- two\\_\n\n*1 attachment left out*", note.text());
  }

  @Test
  public void anUnknownCharsetIsReadAsUtf8() throws Exception {
    MailNote note = MailNote.of(("Subject: x\r\nContent-Type: text/plain; charset=x-unknown\r\n\r\nCafé\r\n").getBytes(StandardCharsets.UTF_8));
    assertEquals("x\n\nCafé", note.text());
  }

  @Test
  public void anUnreadableMessageIsRefused() {
    assertThrows(MailHandler.RefusedException.class, () -> note("Content-Type: multipart/mixed; boundary=\"m\"", "", "no parts at all"));
  }
}
