package net.pieroxy.notes.mail;

import net.pieroxy.nullbird.mail.MailHandler;

import jakarta.mail.BodyPart;
import jakarta.mail.MessagingException;
import jakarta.mail.Multipart;
import jakarta.mail.Part;
import jakarta.mail.Session;
import jakarta.mail.internet.ContentType;
import jakarta.mail.internet.MimeMessage;
import jakarta.mail.internet.MimeMultipart;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.UnsupportedEncodingException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Properties;

/**
 * A received mail as a note: its subject on the first line, then its body. With an HTML body, a
 * Markdown note (see {@link HtmlToMarkdown}) whose title is a heading; otherwise its text as is.
 * Attachments and images are left out, and a last line says how many.
 *
 * @param markdown the note's Markdown option on, for an HTML body; otherwise unset, the note
 *                 following its tags and the user's default.
 */
public record MailNote(String text, boolean markdown) {
  private static final Session SESSION = Session.getInstance(new Properties());

  /** A displayable part of the body. */
  private record Section(String text, boolean html) {}

  private static final class Walk {
    final List<Section> sections = new ArrayList<>();
    int leftOut;
  }

  /**
   * @param content the message as received: headers and body.
   * @throws MailHandler.RefusedException if it isn't a message that can be read.
   */
  public static MailNote of(byte[] content) throws MailHandler.RefusedException {
    Walk walk = new Walk();
    String subject;
    try {
      MimeMessage message = new MimeMessage(SESSION, new ByteArrayInputStream(content));
      subject = message.getSubject() == null ? "" : message.getSubject().replaceAll("[\\p{Cntrl}\\s]+", " ").strip();
      walk(message, walk);
    } catch (MessagingException | IOException | RuntimeException e) {
      throw new MailHandler.RefusedException("The message couldn't be read: " + e.getMessage());
    }

    boolean markdown = walk.sections.stream().anyMatch(Section::html);
    List<String> parts = new ArrayList<>();
    if (!subject.isEmpty()) parts.add(markdown ? "# " + HtmlToMarkdown.escape(subject) : subject);
    for (Section section : walk.sections) {
      String body = section.html() ? HtmlToMarkdown.convert(section.text()) : markdown ? escapedText(section.text()) : plain(section.text());
      if (!body.isEmpty()) parts.add(body);
    }
    if (walk.leftOut > 0) {
      String line = walk.leftOut + (walk.leftOut == 1 ? " attachment" : " attachments") + " left out";
      parts.add(markdown ? "*" + line + "*" : line);
    }
    return new MailNote(String.join("\n\n", parts), markdown);
  }

  private static void walk(Part part, Walk walk) throws MessagingException, IOException {
    if (part.isMimeType("multipart/*") && part.getContent() instanceof Multipart multipart) {
      if (part.isMimeType("multipart/alternative")) {
        Part chosen = alternative(multipart);
        if (chosen != null) walk(chosen, walk);
      } else if (part.isMimeType("multipart/related")) {
        // The root, then what it refers to: images, mostly.
        BodyPart root = multipart.getCount() == 0 ? null : relatedRoot(part, multipart);
        for (int i = 0; i < multipart.getCount(); i++) {
          if (multipart.getBodyPart(i) == root) walk(root, walk);
          else walk.leftOut++;
        }
      } else {
        for (int i = 0; i < multipart.getCount(); i++) walk(multipart.getBodyPart(i), walk);
      }
      return;
    }
    boolean attached = Part.ATTACHMENT.equalsIgnoreCase(part.getDisposition()) || part.getFileName() != null;
    if (!attached && part.isMimeType("text/html")) walk.sections.add(new Section(text(part), true));
    else if (!attached && part.isMimeType("text/plain")) walk.sections.add(new Section(text(part), false));
    else walk.leftOut++;
  }

  /** The richest one shown: the last HTML or multipart, else the last plain text. */
  private static Part alternative(Multipart multipart) throws MessagingException {
    for (int i = multipart.getCount() - 1; i >= 0; i--) {
      BodyPart part = multipart.getBodyPart(i);
      if (part.isMimeType("text/html") || part.isMimeType("multipart/*")) return part;
    }
    for (int i = multipart.getCount() - 1; i >= 0; i--) {
      BodyPart part = multipart.getBodyPart(i);
      if (part.isMimeType("text/plain")) return part;
    }
    return null;
  }

  /** The part its {@code start} parameter names, else the first. */
  private static BodyPart relatedRoot(Part part, Multipart multipart) throws MessagingException {
    String start = new ContentType(part.getContentType()).getParameter("start");
    if (start != null && multipart instanceof MimeMultipart mime) {
      BodyPart named = mime.getBodyPart(start.strip());
      if (named != null) return named;
    }
    return multipart.getBodyPart(0);
  }

  /** Decoded with its charset; one Java doesn't know is read as UTF-8. */
  private static String text(Part part) throws MessagingException, IOException {
    try {
      Object content = part.getContent();
      if (content instanceof String text) return text;
    } catch (UnsupportedEncodingException e) {
      // Read below.
    }
    try (InputStream in = part.getInputStream()) {
      return new String(in.readAllBytes(), StandardCharsets.UTF_8);
    }
  }

  private static String plain(String text) {
    return text.replace("\r\n", "\n").replace('\r', '\n').strip();
  }

  /** Plain text in a Markdown note: its lines as they are, nothing in them read as formatting. */
  private static String escapedText(String text) {
    List<String> lines = new ArrayList<>();
    for (String line : plain(text).split("\n", -1)) lines.add(HtmlToMarkdown.escapeLineStart(HtmlToMarkdown.escape(line)));
    return String.join("\n", lines);
  }
}
