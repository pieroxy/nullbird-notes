package net.pieroxy.notes.android;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Typeface;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

/**
 * The servers: opening one, removing one, adding one. Opened from a launcher shortcut, the way out
 * when a server's page won't open; the web app's Settings › Servers does the same.
 */
public final class SettingsActivity extends Activity {
  private static final int ADD_SERVER = 1;

  @Override
  protected void onCreate(Bundle savedInstanceState) {
    super.onCreate(savedInstanceState);
    if (NotesApp.of(this).servers().servers().isEmpty()) {
      startActivity(new Intent(this, SetupActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK));
      finish();
      return;
    }
    setContentView(R.layout.activity_settings);
    SystemBars.pad(this, findViewById(android.R.id.content));
    findViewById(R.id.open).setOnClickListener(v -> open());
    //noinspection deprecation
    findViewById(R.id.add).setOnClickListener(v -> startActivityForResult(
        new Intent(this, SetupActivity.class).putExtra(SetupActivity.EXTRA_ADDING, true), ADD_SERVER));
    refresh();
  }

  @Override
  @SuppressWarnings("deprecation")
  protected void onActivityResult(int requestCode, int resultCode, Intent data) {
    super.onActivityResult(requestCode, resultCode, data);
    if (requestCode == ADD_SERVER) refresh();
  }

  private void refresh() {
    NotesApp app = NotesApp.of(this);
    ServerStore servers = app.servers();
    ServerStore.Server current = servers.current();
    if (current == null) {
      // The last one removed: back to the setup.
      startActivity(new Intent(this, SetupActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK));
      finish();
      return;
    }
    LinearLayout list = findViewById(R.id.servers);
    list.removeAllViews();
    for (ServerStore.Server server : servers.servers()) list.addView(row(server, server.id.equals(current.id)));
    WebApp webApp = app.webApp();
    TextView build = findViewById(R.id.build);
    build.setText(webApp == null ? "" : getString(R.string.settings_build, webApp.current().build()));
  }

  /** The server's name, its accounts, and Remove. Tapped: it opens. */
  private View row(ServerStore.Server server, boolean inUse) {
    int padding = dp(8);
    LinearLayout row = new LinearLayout(this);
    row.setOrientation(LinearLayout.HORIZONTAL);
    row.setGravity(Gravity.CENTER_VERTICAL);
    row.setPadding(0, padding, 0, padding);
    row.setMinimumHeight(dp(56));
    TypedValue ripple = new TypedValue();
    getTheme().resolveAttribute(android.R.attr.selectableItemBackground, ripple, true);
    row.setBackgroundResource(ripple.resourceId);

    LinearLayout texts = new LinearLayout(this);
    texts.setOrientation(LinearLayout.VERTICAL);
    TextView name = new TextView(this);
    name.setText(server.name());
    name.setTextAppearance(android.R.style.TextAppearance_Material_Subhead);
    if (inUse) name.setTypeface(name.getTypeface(), Typeface.BOLD);
    TextView detail = new TextView(this);
    String accounts = server.accounts.isEmpty() ? getString(R.string.settings_not_logged_in) : String.join(", ", server.accounts);
    detail.setText(inUse ? getString(R.string.settings_in_use) + " · " + accounts : accounts);
    detail.setTextAppearance(android.R.style.TextAppearance_Material_Caption);
    texts.addView(name);
    texts.addView(detail);
    row.addView(texts, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1));

    Button remove = new Button(this, null, 0, android.R.style.Widget_Material_Button_Borderless_Colored);
    remove.setText(R.string.settings_remove);
    remove.setOnClickListener(v -> MainActivity.confirmRemoval(this, server, removed -> {
      if (removed) refresh();
    }));
    row.addView(remove);

    row.setOnClickListener(v -> {
      if (NotesApp.of(this).servers().setCurrent(server.id)) open();
    });
    return row;
  }

  /** The web app of the server in use, started over. */
  private void open() {
    startActivity(MainActivity.restart(this));
    finish();
  }

  private int dp(int value) {
    return Math.round(value * getResources().getDisplayMetrics().density);
  }
}
