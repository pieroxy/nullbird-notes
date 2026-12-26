package net.pieroxy.notes.services;

import jakarta.servlet.http.HttpServlet;
import net.pieroxy.notes.webserver.ExportServlet;
import net.pieroxy.notes.webserver.ImportServlet;
import net.pieroxy.notes.webserver.PublishedPageServlet;
import net.pieroxy.nullbird.config.Configuration;
import net.pieroxy.nullbird.services.IServiceProvider;
import net.pieroxy.nullbird.services.Service;
import net.pieroxy.nullbird.services.SyncService;
import net.pieroxy.nullbird.services.WebApp;

import java.util.List;
import java.util.Map;
import java.util.Set;

/** The Notes app. */
public class NotesWebApp implements WebApp {
  @Override
  public String name() {
    return "Notes";
  }

  @Override
  public Integer port(Configuration config) {
    return config.getHttpPort();
  }

  @Override
  public String sessionCookie() {
    return "notes_session";
  }

  @Override
  public String apiPackage() {
    return "net.pieroxy.notes";
  }

  @Override
  public String webFolder() {
    return "webapp";
  }

  @Override
  public Class<? extends SyncService> syncService() {
    return NoteService.class;
  }

  @Override
  public List<Class<? extends Service>> services() {
    return List.of(NoteService.class, ImportService.class, GuideService.class, MailToNoteService.class);
  }

  @Override
  public Map<String, HttpServlet> servlets(IServiceProvider serviceProvider) {
    return Map.of(
        ExportServlet.PATH, new ExportServlet(serviceProvider),
        ImportServlet.PATH, new ImportServlet(serviceProvider),
        PublishedPageServlet.PATH, new PublishedPageServlet());
  }

  /** Published notes: unpublished, they're gone. */
  @Override
  public Set<String> linkOnlyPaths() {
    return Set.of("/p/");
  }

  @Override
  public Set<String> browserOnlyPages() {
    return Set.of("published.html");
  }

  /** The one that gives pasted HTML to DOMParser, which builds an inert document (see PasteMarkdown.ts). */
  @Override
  public List<String> trustedTypes() {
    return List.of("notes-paste");
  }
}
