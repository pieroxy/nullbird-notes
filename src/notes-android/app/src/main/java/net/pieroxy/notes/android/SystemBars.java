package net.pieroxy.notes.android;

import android.app.Activity;
import android.content.res.Configuration;
import android.os.Build;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;

/**
 * From Android 15, apps that target it are drawn under the status and navigation bars (edge to edge),
 * and from Android 16 they can't opt out. The content is padded by the bars, the display cutout and
 * the keyboard, so that nothing hides behind them; the padding shows the window's background, the
 * web app's own. Before Android 15 the system does it.
 */
final class SystemBars {
  private SystemBars() {}

  static void pad(Activity activity, View content) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) return;
    boolean night = (activity.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
    WindowInsetsController controller = activity.getWindow().getInsetsController();
    if (controller != null) {
      int light = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
      controller.setSystemBarsAppearance(night ? 0 : light, light);
    }
    content.setOnApplyWindowInsetsListener((view, insets) -> {
      android.graphics.Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
      android.graphics.Insets ime = insets.getInsets(WindowInsets.Type.ime());
      view.setPadding(bars.left, bars.top, bars.right, Math.max(bars.bottom, ime.bottom));
      return WindowInsets.CONSUMED;
    });
    content.requestApplyInsets();
  }
}
