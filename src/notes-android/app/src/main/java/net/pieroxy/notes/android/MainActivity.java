package net.pieroxy.notes.android;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.TextView;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.Base64;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * The web app of the server in use, in a webview at the server's address, with its files from the
 * device, and answering its calls (see Bridge, BridgeCall).
 */
public final class MainActivity extends Activity {
  /** The oldest Chrome the web app runs on (see compat.js in the web app): WebView is Chrome. */
  private static final int MIN_WEBVIEW = 111;
  private static final int ADD_SERVER = 1;
  private final Handler main = new Handler(Looper.getMainLooper());
  private WebView webView;
  private WebApp webApp;
  /** The server shown: the one in use when the page opened. */
  private String serverId;
  /** The addServer call waiting for the setup screen's answer. */
  private WebMessagePort addPort;
  private long addCall;
  /** Back goes back in the web app while it can, then leaves it (see {@link #updateBack}). */
  private Object backCallback;
  private boolean backRegistered;

  @Override
  protected void onCreate(Bundle savedInstanceState) {
    super.onCreate(savedInstanceState);
    NotesApp app = NotesApp.of(this);
    webApp = app.webApp();
    if (webApp == null) {
      startActivity(new Intent(this, SetupActivity.class));
      finish();
      return;
    }
    serverId = app.servers().current().id;
    if (webViewMajorVersion() < MIN_WEBVIEW) {
      TextView message = new TextView(this);
      int padding = Math.round(24 * getResources().getDisplayMetrics().density);
      message.setPadding(padding, padding, padding, padding);
      message.setText(getString(R.string.webview_too_old, MIN_WEBVIEW));
      setContentView(message);
      SystemBars.pad(this, message);
      return;
    }
    webView = createWebView(webApp);
    // Padded around it: a WebView draws over its own padding.
    FrameLayout frame = new FrameLayout(this);
    frame.addView(webView);
    setContentView(frame);
    SystemBars.pad(this, frame);
    webView.loadUrl(webApp.server + "/");
    webApp.checkForUpdate();
  }

  /** @return the WebView's major version, or MAX_VALUE if it can't be told: then it's tried. */
  private static int webViewMajorVersion() {
    PackageInfo info = WebView.getCurrentWebViewPackage();
    if (info == null || info.versionName == null) return Integer.MAX_VALUE;
    try {
      return Integer.parseInt(info.versionName.split("\\.")[0]);
    } catch (NumberFormatException e) {
      return Integer.MAX_VALUE;
    }
  }

  @SuppressLint("SetJavaScriptEnabled")
  private WebView createWebView(WebApp webApp) {
    if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) WebView.setWebContentsDebuggingEnabled(true);
    WebView view = new WebView(this);
    view.setLayoutParams(new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    WebSettings settings = view.getSettings();
    settings.setJavaScriptEnabled(true);
    settings.setDomStorageEnabled(true);
    settings.setAllowFileAccess(false);
    settings.setAllowContentAccess(false);
    settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);

    view.setWebViewClient(new Client(webApp));
    return view;
  }

  @Override
  protected void onResume() {
    super.onResume();
    if (webView != null && webApp != null) webApp.checkForUpdate();
  }

  /**
   * The webview writes its cookies to disk now and then: a login just made would be lost if the app
   * were killed in the background before.
   */
  @Override
  protected void onPause() {
    super.onPause();
    CookieManager.getInstance().flush();
  }

  /**
   * Another server became the one in use (switched to, or this one removed, here or in the
   * settings): the activity starts over with it.
   */
  @Override
  protected void onRestart() {
    super.onRestart();
    ServerStore.Server current = NotesApp.of(this).servers().current();
    if (serverId != null && (current == null || !current.id.equals(serverId))) recreate();
  }

  // The web app's calls (see Bridge)

  /**
   * Gives the page its end of a message channel, to the server's origin only: a page on another
   * origin, or a frame, never gets it.
   */
  private void openChannel(WebView view) {
    WebMessagePort[] channel = view.createWebMessageChannel();
    channel[0].setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
      @Override
      public void onMessage(WebMessagePort port, WebMessage message) {
        receive(port, message.getData());
      }
    }, main);
    view.postWebMessage(new WebMessage(Bridge.CHANNEL, new WebMessagePort[]{channel[1]}), Uri.parse(webApp.server));
  }

  private void receive(WebMessagePort port, String message) {
    BridgeCall call;
    try {
      call = BridgeCall.parse(message);
    } catch (BridgeCall.InvalidCallException e) {
      if (e.id >= 0) port.postMessage(new WebMessage(Bridge.refusal(e.id, e.getMessage())));
      return;
    }
    NotesApp app = NotesApp.of(this);
    ServerStore servers = app.servers();
    switch (call.kind) {
      case SERVERS:
        answer(port, call, Bridge.serverList(servers.servers(), serverId));
        break;
      case ADD_SERVER:
        if (addPort != null) answer(addPort, addCall, false);
        addPort = port;
        addCall = call.id;
        //noinspection deprecation
        startActivityForResult(new Intent(this, SetupActivity.class).putExtra(SetupActivity.EXTRA_ADDING, true), ADD_SERVER);
        break;
      case SWITCH_SERVER: {
        ServerStore.Server target = servers.serverAt(call.url);
        if (target == null) {
          port.postMessage(new WebMessage(Bridge.refusal(call.id, "No such server.")));
          break;
        }
        answer(port, call, true);
        // Answered first: this page goes away.
        if (!target.id.equals(serverId) && servers.setCurrent(target.id)) main.post(this::recreate);
        break;
      }
      case REMOVE_SERVER: {
        ServerStore.Server target = servers.serverAt(call.url);
        if (target == null) {
          port.postMessage(new WebMessage(Bridge.refusal(call.id, "No such server.")));
          break;
        }
        confirmRemoval(this, target, removed -> {
          answer(port, call, removed);
          if (removed && target.id.equals(serverId)) main.post(this::recreate);
        });
        break;
      }
      case REPORT_ACCOUNTS:
        servers.setAccounts(serverId, call.accounts);
        answer(port, call, null);
        break;
      case BIOMETRICS:
        answer(port, call, VaultKeys.available(this) ? "biometrics" : null);
        break;
      case VAULT_KEY_SAVE:
        VaultKeys.save(this, webApp.server, call.account, call.key, error -> {
          if (error == null) answer(port, call, true);
          else port.postMessage(new WebMessage(Bridge.refusal(call.id, error.equals("cancelled") ? "Not turned on." : error)));
        });
        break;
      case VAULT_KEY_LOAD:
        VaultKeys.load(this, webApp.server, call.account, (key, error) -> {
          try {
            answer(port, call, key != null ? new JSONObject().put("key", Base64.getEncoder().encodeToString(key)) : new JSONObject().put("error", error));
          } catch (JSONException e) {
            throw new IllegalStateException(e);
          }
        });
        break;
      case VAULT_KEY_FORGET:
        VaultKeys.forget(this, webApp.server, call.account);
        answer(port, call, true);
        break;
    }
  }

  private static void answer(WebMessagePort port, BridgeCall call, Object value) {
    answer(port, call.id, value);
  }

  private static void answer(WebMessagePort port, long id, Object value) {
    try {
      port.postMessage(new WebMessage(Bridge.answer(id, value)));
    } catch (IllegalStateException ignored) {
      // The page is gone, and its port closed.
    }
  }

  @Override
  @SuppressWarnings("deprecation")
  protected void onActivityResult(int requestCode, int resultCode, Intent data) {
    super.onActivityResult(requestCode, resultCode, data);
    if (requestCode != ADD_SERVER || addPort == null) return;
    answer(addPort, addCall, resultCode == RESULT_OK);
    addPort = null;
  }

  interface Removal {
    void done(boolean removed);
  }

  /** Asks the user, then removes the server (see NotesApp.remove). Here and in the settings. */
  static void confirmRemoval(Activity activity, ServerStore.Server server, Removal done) {
    new AlertDialog.Builder(activity)
        .setTitle(activity.getString(R.string.remove_title, server.name()))
        .setMessage(R.string.remove_message)
        .setNegativeButton(android.R.string.cancel, (dialog, which) -> done.done(false))
        .setOnCancelListener(dialog -> done.done(false))
        .setPositiveButton(R.string.remove_confirm, (dialog, which) -> done.done(NotesApp.of(activity).remove(server.id) != null))
        .show();
  }

  /** Before Android 13, and without predictive back: see {@link #updateBack} for the rest. */
  @Override
  @SuppressWarnings("deprecation")
  public void onBackPressed() {
    if (webView != null && webView.canGoBack()) webView.goBack();
    else super.onBackPressed();
  }

  /**
   * From Android 13, with predictive back (enableOnBackInvokedCallback in the manifest; the default
   * from Android 16 for apps that target it), Back no longer calls onBackPressed: the app says in
   * advance whether it handles it. It does while the web app has somewhere to go back to; otherwise
   * the system handles it, and the app goes to the background.
   */
  private void updateBack() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return;
    boolean handle = webView != null && webView.canGoBack();
    if (handle == backRegistered) return;
    if (backCallback == null) backCallback = (OnBackInvokedCallback) () -> {
      if (webView != null && webView.canGoBack()) webView.goBack();
    };
    if (handle) getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, (OnBackInvokedCallback) backCallback);
    else getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback((OnBackInvokedCallback) backCallback);
    backRegistered = handle;
  }

  @Override
  protected void onDestroy() {
    if (webView != null) {
      webView.destroy();
      webView = null;
    }
    super.onDestroy();
  }

  private final class Client extends WebViewClient {
    private final WebApp webApp;
    private final AtomicBoolean loaded = new AtomicBoolean(false);

    Client(WebApp webApp) {
      this.webApp = webApp;
    }

    @Override
    public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
      String url = request.getUrl().toString();
      String path = webApp.routes.localPath(request.getMethod(), url, webApp.current());
      if (path == null) return null;
      if (path.equals(Bridge.PATH)) return respond("text/javascript", "utf-8", webApp.current(), new ByteArrayInputStream(Bridge.script(webApp.server, BuildConfig.VERSION_NAME)));
      WebAppCopy copy = path.equals(AppManifest.INDEX) && request.isForMainFrame()
          ? webApp.copyForPage(loaded.getAndSet(true))
          : webApp.current();
      AppManifest.AppFile entry = copy.entry(path);
      if (entry == null) return null;
      try {
        if (path.equals(AppManifest.INDEX)) {
          // Read as UTF-8: the web app's build writes it so, and says so in its <meta charset>.
          String html = new String(Files.readAllBytes(copy.file(entry).toPath()), StandardCharsets.UTF_8);
          byte[] page = Bridge.inject(html).getBytes(StandardCharsets.UTF_8);
          return respond(entry.mimeType(), "utf-8", copy, new ByteArrayInputStream(page));
        }
        return respond(entry.mimeType(), entry.charset(), copy, new FileInputStream(copy.file(entry)));
      } catch (IOException e) {
        return null;
      }
    }

    /** With the headers the server would send (see SecurityHeadersFilter): the CSP first. */
    private WebResourceResponse respond(String mimeType, String charset, WebAppCopy copy, InputStream body) {
      Map<String, String> headers = new HashMap<>(copy.manifest.headers);
      headers.put("Cache-Control", "no-cache");
      return new WebResourceResponse(mimeType, charset, 200, "OK", headers, body);
    }

    @Override
    public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
      if (webApp.routes.isAppPage(request.getUrl().toString())) return false;
      try {
        startActivity(new Intent(Intent.ACTION_VIEW, request.getUrl()).addCategory(Intent.CATEGORY_BROWSABLE));
      } catch (ActivityNotFoundException ignored) {
        // Nothing to open it with.
      }
      return true;
    }

    @Override
    public void onPageFinished(WebView view, String url) {
      if (view == webView && webApp.routes.isAppPage(url)) openChannel(view);
    }

    @Override
    public void doUpdateVisitedHistory(WebView view, String url, boolean isReload) {
      updateBack();
    }

    @Override
    public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
      if (view == webView) {
        ((ViewGroup) view.getParent()).removeView(view);
        view.destroy();
        webView = null;
        updateBack();
        recreate();
      }
      return true;
    }
  }

  static Intent restart(Activity from) {
    return new Intent(from, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
  }

}
