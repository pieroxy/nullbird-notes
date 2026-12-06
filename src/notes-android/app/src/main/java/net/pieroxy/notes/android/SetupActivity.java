package net.pieroxy.notes.android;

import android.app.Activity;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.KeyEvent;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.widget.Button;
import android.widget.EditText;
import android.widget.ProgressBar;
import android.widget.TextView;

import java.io.IOException;
import java.net.ConnectException;
import java.net.SocketTimeoutException;
import java.net.UnknownHostException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

import javax.net.ssl.SSLException;

/**
 * Asks for the server's address, checks it's a Notes server, and downloads its web app: the first
 * server, which the app then shows, or another one ({@link #EXTRA_ADDING}), added to the list, its
 * result {@code RESULT_OK} if it was, with a Cancel button.
 */
public final class SetupActivity extends Activity {
  static final String EXTRA_ADDING = "adding";

  private final ExecutorService executor = Executors.newSingleThreadExecutor();
  /** Cancelled, or gone: a download under way is deleted once it ends. */
  private final AtomicBoolean cancelled = new AtomicBoolean();
  private boolean adding;
  private final Handler main = new Handler(Looper.getMainLooper());
  private EditText address;
  private Button connect;
  private ProgressBar progress;
  private TextView status;
  private boolean destroyed;

  @Override
  protected void onCreate(Bundle savedInstanceState) {
    super.onCreate(savedInstanceState);
    setContentView(R.layout.activity_setup);
    SystemBars.pad(this, findViewById(android.R.id.content));
    address = findViewById(R.id.address);
    connect = findViewById(R.id.connect);
    progress = findViewById(R.id.progress);
    status = findViewById(R.id.status);
    adding = getIntent().getBooleanExtra(EXTRA_ADDING, false);
    if (adding) {
      ((TextView) findViewById(R.id.title)).setText(R.string.add_title);
      ((TextView) findViewById(R.id.intro)).setText(R.string.add_intro);
      connect.setText(R.string.add_confirm);
      View cancel = findViewById(R.id.cancel);
      cancel.setVisibility(View.VISIBLE);
      cancel.setOnClickListener(v -> finish());
    }
    connect.setOnClickListener(v -> start());
    address.setOnEditorActionListener((v, actionId, event) -> {
      boolean enter = event != null && event.getKeyCode() == KeyEvent.KEYCODE_ENTER && event.getAction() == KeyEvent.ACTION_DOWN;
      if (actionId == EditorInfo.IME_ACTION_GO || enter) {
        start();
        return true;
      }
      return false;
    });
  }

  private void start() {
    String server;
    try {
      server = ServerAddress.normalize(address.getText().toString());
    } catch (IllegalArgumentException e) {
      show(e.getMessage(), false);
      return;
    }
    address.setText(server);
    ServerStore servers = NotesApp.of(this).servers();
    ServerStore.NewServer added;
    try {
      added = servers.begin(server);
    } catch (ServerStore.DuplicateException e) {
      show(getString(R.string.setup_duplicate), false);
      return;
    }
    show(getString(R.string.setup_connecting), true);
    boolean makeCurrent = !adding;
    executor.execute(() -> {
      String error;
      try {
        AppManifest manifest = added.store.fetchManifest(server);
        main.post(() -> show(getString(R.string.setup_downloading), true));
        WebAppCopy copy = added.store.download(server, manifest);
        synchronized (cancelled) {
          if (cancelled.get()) {
            servers.discard(added);
            return;
          }
          servers.add(added, copy, makeCurrent);
        }
        main.post(this::done);
        return;
      } catch (ServerStore.DuplicateException e) {
        error = getString(R.string.setup_duplicate);
      } catch (AppManifest.InvalidManifestException | Fetcher.NotFoundException e) {
        error = getString(R.string.setup_not_notes);
      } catch (SSLException e) {
        error = getString(R.string.setup_certificate);
      } catch (UnknownHostException | ConnectException | SocketTimeoutException e) {
        error = getString(R.string.setup_unreachable);
      } catch (WebAppStore.CorruptDownloadException e) {
        error = getString(R.string.setup_corrupt);
      } catch (IOException e) {
        error = getString(R.string.setup_failed, String.valueOf(e.getMessage()));
      }
      servers.discard(added);
      String message = error;
      main.post(() -> show(message, false));
    });
  }

  private void done() {
    if (destroyed) return;
    if (adding) {
      setResult(RESULT_OK);
    } else {
      startActivity(MainActivity.restart(this));
    }
    finish();
  }

  private void show(String message, boolean working) {
    if (destroyed) return;
    status.setText(message);
    status.setVisibility(message == null ? View.GONE : View.VISIBLE);
    progress.setVisibility(working ? View.VISIBLE : View.GONE);
    connect.setEnabled(!working);
    address.setEnabled(!working);
  }

  @Override
  protected void onDestroy() {
    destroyed = true;
    // Added already, or not to be: Cancel, Back, or the screen gone.
    synchronized (cancelled) {
      cancelled.set(true);
    }
    executor.shutdown();
    super.onDestroy();
  }
}
