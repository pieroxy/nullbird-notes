package net.pieroxy.notes.services;

import jakarta.servlet.http.HttpServlet;
import net.pieroxy.notes.webserver.ExportServlet;
import net.pieroxy.notes.webserver.ImportServlet;
import net.pieroxy.notes.webserver.PublishedPageServlet;
import net.pieroxy.nullbird.services.IServiceProvider;
import net.pieroxy.nullbird.services.Service;
import net.pieroxy.nullbird.services.WebApp;

import java.util.List;
import java.util.Map;

/** Notes' own part of the web server. */
public class NotesWebApp implements WebApp {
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
}
