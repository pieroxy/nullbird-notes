package net.pieroxy.notes.android;

import org.junit.Test;

import org.json.JSONArray;
import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.util.List;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

public class BridgeTest {
  @Test
  public void itsScriptGoesBeforeThePagesFirstScript() {
    String page = "<!doctype html><html><head><meta charset=UTF-8><title>Notes</title><script defer src=/bundle-1.js></script></head>"
        + "<body><script src=/compat.js></script></body></html>";
    assertEquals("<!doctype html><html><head><meta charset=UTF-8><title>Notes</title><script src=/nullbird-native.js></script>"
        + "<script defer src=/bundle-1.js></script></head><body><script src=/compat.js></script></body></html>", Bridge.inject(page));
  }

  @Test
  public void withoutAScriptItGoesAtTheEndOfTheHead() {
    assertEquals("<HEAD><title>x</title><script src=/nullbird-native.js></script></HEAD>", Bridge.inject("<HEAD><title>x</title></HEAD>"));
  }

  @Test
  public void itDefinesWhatPlatformTsReads() {
    String script = new String(Bridge.script("https://notes.example.com:8443", "1.0.0"), StandardCharsets.UTF_8);
    assertTrue(script.startsWith("(function () {\n"));
    assertTrue(script.endsWith("})();\n"));
    assertTrue(script.contains("    platform: \"android\",\n"));
    assertTrue(script.contains("    serverUrl: \"https:\\/\\/notes.example.com:8443\",\n"));
    assertTrue(script.contains("    appVersion: \"1.0.0\",\n"));
    assertTrue(script.contains("e.data !== \"nullbird\""));
    assertTrue(script.contains("call: function (name, args) {"));
  }

  @Test
  public void answersAndRefusals() throws Exception {
    assertEquals(new JSONObject("{\"id\":3,\"value\":true}").toString(), new JSONObject(Bridge.answer(3, true)).toString());
    assertTrue(new JSONObject(Bridge.answer(4, null)).isNull("value"));
    JSONObject refusal = new JSONObject(Bridge.refusal(5, "No such server."));
    assertEquals(5, refusal.getLong("id"));
    assertEquals("No such server.", refusal.getString("error"));
  }

  @Test
  public void theServerListMarksTheOneInUse() throws Exception {
    ServerStore.Server a = new ServerStore.Server("a", "https://a.example.com", List.of("alice", "bob"));
    ServerStore.Server b = new ServerStore.Server("b", "https://b.example.com:8443", List.of());
    JSONArray list = Bridge.serverList(List.of(a, b), "b");
    assertEquals("https://a.example.com", list.getJSONObject(0).getString("url"));
    assertEquals("[\"alice\",\"bob\"]", list.getJSONObject(0).getJSONArray("accounts").toString());
    assertFalse(list.getJSONObject(0).getBoolean("current"));
    assertEquals(0, list.getJSONObject(1).getJSONArray("accounts").length());
    assertTrue(list.getJSONObject(1).getBoolean("current"));
  }
}
