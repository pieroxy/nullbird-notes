package net.pieroxy.notes.android;

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.hardware.biometrics.BiometricManager;
import android.hardware.biometrics.BiometricPrompt;
import android.os.Build;
import android.os.CancellationSignal;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;

import java.security.KeyStore;
import java.util.Base64;
import java.util.concurrent.atomic.AtomicBoolean;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * The vault's data keys (see BridgeCall.VAULT_KEY_SAVE), one per server and account, encrypted by a
 * Keystore key that only the biometrics enrolled now unlock, at each use: never backed up (the app
 * isn't), and invalidated when a fingerprint is enrolled. The encrypted key and its IV are in the
 * app's preferences. Android 9 or later: BiometricPrompt.
 */
final class VaultKeys {
  private static final String KEYSTORE = "AndroidKeyStore";
  private static final String PREFS = "vault-keys";
  private static final String CIPHER = "AES/GCM/NoPadding";
  private static final int TAG_BITS = 128;

  interface Saved {
    /** @param error null if kept; "cancelled" if the user didn't confirm; otherwise why not. */
    void done(String error);
  }

  interface Loaded {
    /** @param key null: see {@code error}, "cancelled" or "gone". */
    void done(byte[] key, String error);
  }

  private VaultKeys() {}

  /** Whether biometrics are enrolled that can guard a key. */
  @SuppressWarnings("deprecation") // Android 10's canAuthenticate(): the only one there.
  static boolean available(Context context) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return false;
    BiometricManager manager = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q ? context.getSystemService(BiometricManager.class) : null;
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      return manager.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG) == BiometricManager.BIOMETRIC_SUCCESS;
    }
    if (manager != null) {
      return manager.canAuthenticate() == BiometricManager.BIOMETRIC_SUCCESS;
    }
    // Android 9 has no BiometricManager: such a key can only be made with a fingerprint enrolled.
    String probe = "vault-probe";
    try {
      newKey(probe);
      return true;
    } catch (Exception e) {
      return false;
    } finally {
      deleteKey(probe);
    }
  }

  /** Replaces the one kept, if any; the user confirms with the biometrics first. */
  static void save(Activity activity, String server, String account, byte[] key, Saved done) {
    String alias = alias(server, account);
    Cipher cipher;
    try {
      forget(activity, server, account);
      cipher = Cipher.getInstance(CIPHER);
      cipher.init(Cipher.ENCRYPT_MODE, newKey(alias));
    } catch (Exception e) {
      deleteKey(alias);
      done.done("The key couldn't be kept: " + e.getMessage());
      return;
    }
    prompt(activity, activity.getString(R.string.biometric_save_title), cipher, (unlocked, error) -> {
      if (unlocked == null) {
        deleteKey(alias);
        done.done(error);
        return;
      }
      try {
        byte[] encrypted = unlocked.doFinal(key);
        prefs(activity).edit().putString(alias, encode(unlocked.getIV()) + ":" + encode(encrypted)).apply();
        done.done(null);
      } catch (Exception e) {
        deleteKey(alias);
        done.done("The key couldn't be kept: " + e.getMessage());
      }
    });
  }

  static void load(Activity activity, String server, String account, Loaded done) {
    String alias = alias(server, account);
    String stored = prefs(activity).getString(alias, null);
    int colon = stored == null ? -1 : stored.indexOf(':');
    Cipher cipher;
    byte[] encrypted;
    try {
      KeyStore keys = keyStore();
      SecretKey secret = (SecretKey) keys.getKey(alias, null);
      if (colon < 0 || secret == null) {
        forget(activity, server, account);
        done.done(null, "gone");
        return;
      }
      encrypted = Base64.getDecoder().decode(stored.substring(colon + 1));
      cipher = Cipher.getInstance(CIPHER);
      cipher.init(Cipher.DECRYPT_MODE, secret, new GCMParameterSpec(TAG_BITS, Base64.getDecoder().decode(stored.substring(0, colon))));
    } catch (Exception e) {
      // KeyPermanentlyInvalidatedException, for one: a fingerprint enrolled since.
      forget(activity, server, account);
      done.done(null, "gone");
      return;
    }
    prompt(activity, activity.getString(R.string.biometric_unlock_title), cipher, (unlocked, error) -> {
      if (unlocked == null) {
        done.done(null, error);
        return;
      }
      try {
        done.done(unlocked.doFinal(encrypted), null);
      } catch (Exception e) {
        forget(activity, server, account);
        done.done(null, "gone");
      }
    });
  }

  static void forget(Context context, String server, String account) {
    String alias = alias(server, account);
    deleteKey(alias);
    prefs(context).edit().remove(alias).apply();
  }

  /** Every account's, once the server is removed. */
  static void forgetServer(Context context, String server) {
    SharedPreferences prefs = prefs(context);
    SharedPreferences.Editor editor = prefs.edit();
    for (String alias : prefs.getAll().keySet()) {
      if (!alias.startsWith(prefix(server))) continue;
      deleteKey(alias);
      editor.remove(alias);
    }
    editor.apply();
  }

  private interface Prompted {
    /** @param cipher null: see {@code error}. */
    void done(Cipher cipher, String error);
  }

  /** The cipher, once the biometrics unlocked it; "cancelled" otherwise, "gone" if there are none any more. */
  private static void prompt(Activity activity, String title, Cipher cipher, Prompted then) {
    AtomicBoolean answered = new AtomicBoolean();
    // Once: the negative button and an error may both come.
    Prompted done = (unlocked, error) -> {
      if (!answered.getAndSet(true)) then.done(unlocked, error);
    };
    BiometricPrompt.Builder builder = new BiometricPrompt.Builder(activity).setTitle(title);
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) builder.setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG);
    builder.setNegativeButton(activity.getString(R.string.biometric_cancel), activity.getMainExecutor(), (dialog, which) -> done.done(null, "cancelled"));
    builder.build().authenticate(new BiometricPrompt.CryptoObject(cipher), new CancellationSignal(), activity.getMainExecutor(),
        new BiometricPrompt.AuthenticationCallback() {
          @Override
          public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
            done.done(result.getCryptoObject().getCipher(), null);
          }

          @Override
          public void onAuthenticationError(int code, CharSequence message) {
            // Locked out, timed out, cancelled: the web app's password is the way back, the key stays.
            boolean none = code == BiometricPrompt.BIOMETRIC_ERROR_NO_BIOMETRICS || code == BiometricPrompt.BIOMETRIC_ERROR_HW_NOT_PRESENT;
            done.done(null, none ? "gone" : "cancelled");
          }
        });
  }

  private static SecretKey newKey(String alias) throws Exception {
    KeyGenParameterSpec.Builder spec = new KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
        .setKeySize(256)
        // At each use: before Android 11, that's what a validity of -1, the default, means.
        .setUserAuthenticationRequired(true)
        .setInvalidatedByBiometricEnrollment(true);
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) spec.setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG);
    KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE);
    generator.init(spec.build());
    return generator.generateKey();
  }

  private static void deleteKey(String alias) {
    try {
      keyStore().deleteEntry(alias);
    } catch (Exception ignored) {
      // Not there: nothing to delete.
    }
  }

  private static KeyStore keyStore() throws Exception {
    KeyStore keys = KeyStore.getInstance(KEYSTORE);
    keys.load(null);
    return keys;
  }

  private static SharedPreferences prefs(Context context) {
    return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
  }

  /** As ServerAddress normalizes it, and a username: neither has a space. */
  private static String alias(String server, String account) {
    return prefix(server) + account;
  }

  private static String prefix(String server) {
    return "vault " + server + " ";
  }

  private static String encode(byte[] bytes) {
    return Base64.getEncoder().encodeToString(bytes);
  }
}
