package net.pieroxy.notes.android;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Locale;

/**
 * Tells the web app it's in the Android app: {@code window.NullbirdNative} (see Platform.ts in the
 * web app), defined before the page's own script runs.
 * <p>
 * The app serves it as a script at {@link #PATH} on the server's origin, and adds it to the page as
 * it serves index.html: the CSP allows the server's own scripts, not inline ones. This works with any
 * WebView, where document-start scripts need a recent one.
 * <p>
 * Its {@code call(name, args)} asks the app for something (see {@link BridgeCall}), and returns a
 * Promise of the answer, as iOS's does. Here it goes through a message channel: once the page has
 * loaded, the app posts it one end of a channel, to the server's origin only ({@link #CHANNEL});
 * the calls made before wait for it. Each call is a JSON message {@code { id, name, args }}, each
 * answer {@code { id, value }} or {@code { id, error }} (see {@link #answer}, {@link #refusal}).
 * A {@code @JavascriptInterface} would be offered to every frame, whatever its origin.
 */
final class Bridge {
  /** On the server's origin, answered by the app: the server has nothing there. */
  static final String PATH = "nullbird-native.js";
  /** The message that carries the channel's port. */
  static final String CHANNEL = "nullbird";
  private static final String TAG = "<script src=/" + PATH + "></script>";

  private Bridge() {}

  /** @param version the app's own (its versionName), shown with the web app's. */
  static byte[] script(String server, String version) {
    String js = "(function () {\n"
        + "  var port = null, queue = [], pending = {}, next = 0;\n"
        // From the app only: its messages have no source window, a frame's have one.
        + "  window.addEventListener(\"message\", function (e) {\n"
        + "    if (port || e.source !== null || e.data !== \"" + CHANNEL + "\" || !e.ports || e.ports.length !== 1) return;\n"
        + "    e.stopImmediatePropagation();\n"
        + "    port = e.ports[0];\n"
        + "    port.onmessage = function (m) {\n"
        + "      var r;\n"
        + "      try { r = JSON.parse(m.data); } catch (x) { return; }\n"
        + "      var p = pending[r.id];\n"
        + "      if (!p) return;\n"
        + "      delete pending[r.id];\n"
        + "      if (typeof r.error === \"string\") p.reject(new Error(r.error)); else p.resolve(r.value);\n"
        + "    };\n"
        + "    queue.forEach(function (s) { port.postMessage(s); });\n"
        + "    queue = [];\n"
        + "  });\n"
        + "  window.NullbirdNative = Object.freeze({\n"
        + "    platform: \"android\",\n"
        + "    serverUrl: " + quote(server) + ",\n"
        + "    appVersion: " + quote(version) + ",\n"
        + "    call: function (name, args) {\n"
        + "      return new Promise(function (resolve, reject) {\n"
        + "        var id = ++next;\n"
        + "        pending[id] = { resolve: resolve, reject: reject };\n"
        + "        var s = JSON.stringify({ id: id, name: name, args: args === undefined ? null : args });\n"
        + "        if (port) port.postMessage(s); else queue.push(s);\n"
        + "      });\n"
        + "    }\n"
        + "  });\n"
        + "})();\n";
    return js.getBytes(StandardCharsets.UTF_8);
  }

  /** The answer to call {@code id}: {@code value} as JSON (a JSONObject, JSONArray, String, Boolean, or null). */
  static String answer(long id, Object value) {
    try {
      return new JSONObject().put("id", id).put("value", value == null ? JSONObject.NULL : value).toString();
    } catch (JSONException e) {
      throw new IllegalArgumentException(e);
    }
  }

  /** Call {@code id} refused: its Promise is rejected with {@code message}. */
  static String refusal(long id, String message) {
    try {
      return new JSONObject().put("id", id).put("error", message).toString();
    } catch (JSONException e) {
      throw new IllegalArgumentException(e);
    }
  }

  /** The answer to {@code servers}: each server, as the web app reads it (see NativeServers.ts). */
  static JSONArray serverList(List<ServerStore.Server> servers, String currentId) {
    try {
      JSONArray list = new JSONArray();
      for (ServerStore.Server server : servers) {
        list.put(new JSONObject().put("url", server.url).put("accounts", new JSONArray(server.accounts)).put("current", server.id.equals(currentId)));
      }
      return list;
    } catch (JSONException e) {
      throw new IllegalArgumentException(e);
    }
  }

  /** @return {@code html} with the bridge's script before its first script, so that it runs first. */
  static String inject(String html) {
    String lower = html.toLowerCase(Locale.ROOT);
    int at = lower.indexOf("<script");
    if (at < 0) at = lower.indexOf("</head>");
    if (at < 0) at = 0;
    return html.substring(0, at) + TAG + html.substring(at);
  }

  /** A JavaScript string literal: the server's address, checked already, or the app's version, escaped anyway. */
  private static String quote(String text) {
    StringBuilder out = new StringBuilder("\"");
    for (int i = 0; i < text.length(); i++) {
      char c = text.charAt(i);
      if (c == '"' || c == '\\' || c == '/') out.append('\\').append(c);
      else if (c < 0x20 || c == 0x2028 || c == 0x2029) out.append(String.format("\\u%04x", (int) c));
      else out.append(c);
    }
    return out.append('"').toString();
  }
}
