package net.pieroxy.nullbird.api.metadata;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import net.pieroxy.nullbird.services.WebApp;

public interface ApiEndpoint {
  /** @param app the one the request is for. */
  void process(HttpServletRequest req, HttpServletResponse res, WebApp app);
}
