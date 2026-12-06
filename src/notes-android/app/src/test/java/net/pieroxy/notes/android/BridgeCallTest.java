package net.pieroxy.notes.android;

import org.junit.Test;

import java.util.List;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertThrows;

public class BridgeCallTest {
  private static BridgeCall parse(String json) throws BridgeCall.InvalidCallException {
    return BridgeCall.parse(json);
  }

  private static void assertInvalid(long id, String json) {
    BridgeCall.InvalidCallException e = assertThrows(BridgeCall.InvalidCallException.class, () -> BridgeCall.parse(json));
    assertEquals(json, id, e.id);
  }

  @Test
  public void theCalls() throws Exception {
    BridgeCall servers = parse("{\"id\":1,\"name\":\"servers\",\"args\":null}");
    assertEquals(1, servers.id);
    assertEquals(BridgeCall.Kind.SERVERS, servers.kind);
    assertEquals(BridgeCall.Kind.ADD_SERVER, parse("{\"id\":2,\"name\":\"addServer\"}").kind);
    BridgeCall switching = parse("{\"id\":3,\"name\":\"switchServer\",\"args\":{\"url\":\"https://notes.example.com\"}}");
    assertEquals(BridgeCall.Kind.SWITCH_SERVER, switching.kind);
    assertEquals("https://notes.example.com", switching.url);
    BridgeCall removing = parse("{\"id\":4,\"name\":\"removeServer\",\"args\":{\"url\":\"https://notes.example.com:8443\"}}");
    assertEquals(BridgeCall.Kind.REMOVE_SERVER, removing.kind);
    assertEquals("https://notes.example.com:8443", removing.url);
    BridgeCall report = parse("{\"id\":5,\"name\":\"reportAccounts\",\"args\":{\"accounts\":[\"alice\",\"b.o_b-2\"]}}");
    assertEquals(List.of("alice", "b.o_b-2"), report.accounts);
    assertNull(report.url);
    assertEquals(List.of(), parse("{\"id\":6,\"name\":\"reportAccounts\",\"args\":{\"accounts\":[]}}").accounts);
  }

  @Test
  public void anythingElseIsRefused() {
    assertInvalid(-1, "servers");
    assertInvalid(-1, "{\"name\":\"servers\"}");
    assertInvalid(-1, "{\"id\":\"x\",\"name\":\"servers\"}");
    assertInvalid(7, "{\"id\":7,\"name\":\"deleteEverything\"}");
    assertInvalid(7, "{\"id\":7}");
    assertInvalid(7, "{\"id\":7,\"name\":\"switchServer\"}");
    assertInvalid(7, "{\"id\":7,\"name\":\"switchServer\",\"args\":{\"url\":\"notes.example.com\"}}");
    assertInvalid(7, "{\"id\":7,\"name\":\"switchServer\",\"args\":{\"url\":\"https://notes.example.com/\"}}");
    assertInvalid(7, "{\"id\":7,\"name\":\"removeServer\",\"args\":{\"url\":\"http://notes.example.com\"}}");
    assertInvalid(7, "{\"id\":7,\"name\":\"removeServer\",\"args\":{\"url\":3}}");
    assertInvalid(7, "{\"id\":7,\"name\":\"reportAccounts\",\"args\":{\"accounts\":\"alice\"}}");
    assertInvalid(7, "{\"id\":7,\"name\":\"reportAccounts\",\"args\":{\"accounts\":[\"Alice\"]}}");
    assertInvalid(7, "{\"id\":7,\"name\":\"reportAccounts\",\"args\":{\"accounts\":[\"alice\",3]}}");
    assertInvalid(7, "{\"id\":7,\"name\":\"reportAccounts\",\"args\":{\"accounts\":[\"-alice\"]}}");
    assertInvalid(7, "{\"id\":7,\"name\":\"reportAccounts\",\"args\":{\"accounts\":[\"" + "a".repeat(65) + "\"]}}");
    StringBuilder many = new StringBuilder();
    for (int i = 0; i <= BridgeCall.MAX_ACCOUNTS; i++) many.append(i == 0 ? "" : ",").append("\"alice\"");
    assertInvalid(7, "{\"id\":7,\"name\":\"reportAccounts\",\"args\":{\"accounts\":[" + many + "]}}");
  }
}
