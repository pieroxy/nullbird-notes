package net.pieroxy.notes.android;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Base64;
import java.util.Collections;
import java.util.List;
import java.util.regex.Pattern;

/**
 * What the web app asks of the app, through {@code NullbirdNative.call} (see Bridge): checked, since
 * the message comes from a page. The same calls as the iOS app's.
 */
final class BridgeCall {
  static final int MAX_ACCOUNTS = 100;
  /** The vault's data key: AES-256. */
  static final int VAULT_KEY_BYTES = 32;
  private static final Pattern USERNAME = Pattern.compile("[a-z0-9][a-z0-9._-]{0,63}");

  enum Kind {
    /** The servers in the app, the one in use marked. */
    SERVERS,
    /** The app's screen to add one: answers whether it was added (false: cancelled). */
    ADD_SERVER,
    /** To the server at {@link #url}: the app shows it in place of this page. */
    SWITCH_SERVER,
    /** Asks the user first: answers whether it was removed. */
    REMOVE_SERVER,
    /** The {@link #accounts} logged in on the page's server, for the app to show next to it. */
    REPORT_ACCOUNTS,
    /** The biometrics the device unlocks with: "biometrics", or null for none (see VaultKeys). */
    BIOMETRICS,
    /** The vault's data {@link #key} of {@link #account} on the page's server, to keep behind the biometrics. */
    VAULT_KEY_SAVE,
    /**
     * That key, after the biometrics: {@code { key }} in base64, or {@code { error }}: "cancelled",
     * or "gone" (none kept, or invalidated by a fingerprint enrolled since).
     */
    VAULT_KEY_LOAD,
    VAULT_KEY_FORGET,
  }

  static final class InvalidCallException extends Exception {
    /** The call's ID, to refuse it; -1 if there's none. */
    final long id;

    InvalidCallException(long id, String message) {
      super(message);
      this.id = id;
    }
  }

  final long id;
  final Kind kind;
  /** For SWITCH_SERVER and REMOVE_SERVER. */
  final String url;
  /** For REPORT_ACCOUNTS. */
  final List<String> accounts;
  /** For the VAULT_KEY_ calls. */
  final String account;
  /** For VAULT_KEY_SAVE. */
  final byte[] key;

  private BridgeCall(long id, Kind kind, String url, List<String> accounts) {
    this(id, kind, url, accounts, null, null);
  }

  private BridgeCall(long id, Kind kind, String url, List<String> accounts, String account, byte[] key) {
    this.id = id;
    this.kind = kind;
    this.url = url;
    this.accounts = accounts;
    this.account = account;
    this.key = key;
  }

  /** @param message as the page sent it: {@code { id, name, args }}, as JSON. */
  static BridgeCall parse(String message) throws InvalidCallException {
    JSONObject json;
    long id;
    try {
      json = new JSONObject(message);
      id = json.getLong("id");
    } catch (JSONException | NullPointerException e) {
      throw new InvalidCallException(-1, "Not a call.");
    }
    String name = json.optString("name", "");
    JSONObject args = json.optJSONObject("args");
    switch (name) {
      case "servers":
        return new BridgeCall(id, Kind.SERVERS, null, null);
      case "addServer":
        return new BridgeCall(id, Kind.ADD_SERVER, null, null);
      case "switchServer":
      case "removeServer": {
        Object url = args == null ? null : args.opt("url");
        if (!(url instanceof String) || !url.equals(normalized((String) url))) throw new InvalidCallException(id, name + ": not a server's address.");
        return new BridgeCall(id, name.equals("switchServer") ? Kind.SWITCH_SERVER : Kind.REMOVE_SERVER, (String) url, null);
      }
      case "reportAccounts": {
        JSONArray list = args == null ? null : args.optJSONArray("accounts");
        if (list == null || list.length() > MAX_ACCOUNTS) throw new InvalidCallException(id, "reportAccounts: no list.");
        List<String> accounts = new ArrayList<>();
        for (int i = 0; i < list.length(); i++) {
          Object item = list.opt(i);
          if (!(item instanceof String) || !USERNAME.matcher((String) item).matches()) throw new InvalidCallException(id, "reportAccounts: not usernames.");
          accounts.add((String) item);
        }
        return new BridgeCall(id, Kind.REPORT_ACCOUNTS, null, Collections.unmodifiableList(accounts));
      }
      case "biometrics":
        return new BridgeCall(id, Kind.BIOMETRICS, null, null);
      case "vaultKeySave":
      case "vaultKeyLoad":
      case "vaultKeyForget": {
        Object account = args == null ? null : args.opt("account");
        if (!(account instanceof String) || !USERNAME.matcher((String) account).matches()) throw new InvalidCallException(id, name + ": not a username.");
        if (name.equals("vaultKeyLoad")) return new BridgeCall(id, Kind.VAULT_KEY_LOAD, null, null, (String) account, null);
        if (name.equals("vaultKeyForget")) return new BridgeCall(id, Kind.VAULT_KEY_FORGET, null, null, (String) account, null);
        byte[] key = decoded(args.opt("key"));
        if (key == null || key.length != VAULT_KEY_BYTES) throw new InvalidCallException(id, "vaultKeySave: not a key.");
        return new BridgeCall(id, Kind.VAULT_KEY_SAVE, null, null, (String) account, key);
      }
      default:
        throw new InvalidCallException(id, "Unknown call.");
    }
  }

  private static byte[] decoded(Object base64) {
    if (!(base64 instanceof String)) return null;
    try {
      return Base64.getDecoder().decode((String) base64);
    } catch (IllegalArgumentException e) {
      return null;
    }
  }

  private static String normalized(String url) {
    try {
      return ServerAddress.normalize(url);
    } catch (IllegalArgumentException e) {
      return null;
    }
  }
}
