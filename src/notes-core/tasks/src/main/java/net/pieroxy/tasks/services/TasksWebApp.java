package net.pieroxy.tasks.services;

import jakarta.servlet.http.HttpServlet;
import net.pieroxy.nullbird.config.Configuration;
import net.pieroxy.nullbird.services.IServiceProvider;
import net.pieroxy.nullbird.services.Service;
import net.pieroxy.nullbird.services.SyncService;
import net.pieroxy.nullbird.services.WebApp;

import java.util.List;
import java.util.Map;
import java.util.Set;

/** The Tasks app: off unless config.json has a tasksPort. */
public class TasksWebApp implements WebApp {
  @Override
  public String name() {
    return "Tasks";
  }

  @Override
  public Integer port(Configuration config) {
    return config.getTasksPort();
  }

  @Override
  public String sessionCookie() {
    return "tasks_session";
  }

  @Override
  public String apiPackage() {
    return "net.pieroxy.tasks";
  }

  @Override
  public String webFolder() {
    return "webapp-tasks";
  }

  @Override
  public Class<? extends SyncService> syncService() {
    return TaskService.class;
  }

  @Override
  public List<Class<? extends Service>> services() {
    return List.of(TaskService.class, MailToTaskService.class);
  }

  @Override
  public Map<String, HttpServlet> servlets(IServiceProvider serviceProvider) {
    return Map.of();
  }

  @Override
  public Set<String> linkOnlyPaths() {
    return Set.of();
  }

  @Override
  public Set<String> browserOnlyPages() {
    return Set.of();
  }

  @Override
  public List<String> trustedTypes() {
    return List.of();
  }
}
