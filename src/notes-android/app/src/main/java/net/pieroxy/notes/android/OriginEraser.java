package net.pieroxy.notes.android;

import android.annotation.SuppressLint;
import android.content.Context;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebStorage;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;

/**
 * Deletes what a removed server left in the webview: its origin's data. {@link WebStorage#deleteOrigin}
 * deletes IndexedDB (the notes) and the like, but not localStorage (the settings, the last account):
 * a page on the origin clears that, in a webview never shown. The app answers its every request
 * itself (see {@link #PAGE}): nothing reaches the network, offline it works the same.
 */
final class OriginEraser {
  private static final String PAGE = "/nullbird-erase";
  private static final String HTML = "<!doctype html><meta charset=utf-8><script>"
      + "try { localStorage.clear(); sessionStorage.clear(); } catch (e) {}"
      + "</script>";
  /** Kept until they're done: nothing else holds them. */
  private static final Set<WebView> running = new HashSet<>();

  private OriginEraser() {}

  /** On the main thread. @param server as https://host[:port]. */
  @SuppressLint("SetJavaScriptEnabled")
  static void erase(Context context, String server) {
    WebView view = new WebView(context.getApplicationContext());
    running.add(view);
    view.getSettings().setJavaScriptEnabled(true);
    view.getSettings().setDomStorageEnabled(true);
    view.getSettings().setAllowFileAccess(false);
    view.getSettings().setAllowContentAccess(false);
    view.setWebViewClient(new WebViewClient() {
      @Override
      public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest request) {
        boolean page = request.getUrl().toString().equals(server + PAGE);
        byte[] body = page ? HTML.getBytes(StandardCharsets.UTF_8) : new byte[0];
        return new WebResourceResponse(page ? "text/html" : "text/plain", "utf-8", page ? 200 : 404, page ? "OK" : "Not Found",
            Map.of("Cache-Control", "no-store"), new ByteArrayInputStream(body));
      }

      @Override
      public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest request) {
        return true;
      }

      @Override
      public void onPageFinished(WebView v, String url) {
        if (!running.remove(v)) return;
        v.destroy();
        WebStorage.getInstance().deleteOrigin(server);
      }
    });
    view.loadUrl(server + PAGE);
  }
}
