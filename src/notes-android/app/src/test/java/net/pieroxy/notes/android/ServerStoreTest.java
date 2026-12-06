package net.pieroxy.notes.android;

import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

import java.io.File;
import java.io.InputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.Arrays;
import java.util.List;
import java.util.Map;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotEquals;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;

public class ServerStoreTest {
  private static final String OTHER = "https://other.example.com";

  @Rule
  public TemporaryFolder tmp = new TemporaryFolder();

  /** Several fake servers, by address. */
  private static final class Servers implements Fetcher {
    final Map<String, TestServer> byAddress = Map.of(TestServer.ADDRESS, new TestServer("b1"), OTHER, new TestServer("b1", OTHER));

    @Override
    public InputStream open(String url) throws IOException {
      for (Map.Entry<String, TestServer> server : byAddress.entrySet()) {
        if (url.startsWith(server.getKey() + "/")) return server.getValue().open(url);
      }
      throw new NotFoundException(url);
    }
  }

  private final Servers fetcher = new Servers();

  private String[] children(File dir) {
    String[] names = dir.list();
    if (names == null) return new String[0];
    Arrays.sort(names);
    return names;
  }

  private File serversDir() {
    return new File(tmp.getRoot(), "servers");
  }

  /** Sets up {@code url} as the setup screen does: its web app downloaded, then listed. */
  private ServerStore.Server add(ServerStore store, String url, boolean makeCurrent) throws Exception {
    ServerStore.NewServer added = store.begin(url);
    return store.add(added, added.store.download(url, added.store.fetchManifest(url)), makeCurrent);
  }

  @Test
  public void serversAreAddedAndKept() throws Exception {
    ServerStore store = new ServerStore(tmp.getRoot(), fetcher);
    assertNull(store.current());
    ServerStore.Server first = add(store, TestServer.ADDRESS, false);
    assertEquals("The only one: in use", first, store.current());
    ServerStore.Server second = add(store, OTHER, false);
    assertEquals(first, store.current());

    ServerStore reopened = new ServerStore(tmp.getRoot(), fetcher);
    assertEquals(List.of(first, second), reopened.servers());
    assertEquals(first, reopened.current());
    assertEquals(OTHER, reopened.store(second.id).installed().server);
    assertEquals("b1", reopened.store(first.id).installed().copy.build());
    assertEquals("other.example.com", second.name());
  }

  @Test
  public void theSameServerIsntAddedTwice() throws Exception {
    ServerStore store = new ServerStore(tmp.getRoot(), fetcher);
    add(store, TestServer.ADDRESS, true);
    assertThrows(ServerStore.DuplicateException.class, () -> store.begin(TestServer.ADDRESS));

    // Two setups of the same server at once: the second to finish is refused, and deleted.
    ServerStore.NewServer a = store.begin(OTHER);
    ServerStore.NewServer b = store.begin(OTHER);
    WebAppCopy copyA = a.store.download(OTHER, a.store.fetchManifest(OTHER));
    WebAppCopy copyB = b.store.download(OTHER, b.store.fetchManifest(OTHER));
    store.add(a, copyA, false);
    assertThrows(ServerStore.DuplicateException.class, () -> store.add(b, copyB, false));
    assertEquals(2, store.servers().size());
    assertEquals(2, children(serversDir()).length);
  }

  @Test
  public void eachServerHasItsOwnCopy() throws Exception {
    ServerStore store = new ServerStore(tmp.getRoot(), fetcher);
    ServerStore.Server first = add(store, TestServer.ADDRESS, true);
    ServerStore.Server second = add(store, OTHER, true);
    WebAppCopy copyA = store.store(first.id).installed().copy;
    WebAppCopy copyB = store.store(second.id).installed().copy;
    assertEquals(copyA.build(), copyB.build());
    assertNotEquals(copyA.dir, copyB.dir);

    fetcher.byAddress.get(OTHER).setBuild("b2");
    WebAppStore otherStore = store.store(second.id);
    otherStore.use(OTHER, otherStore.download(OTHER, otherStore.fetchManifest(OTHER)));
    assertEquals("b1", store.store(first.id).installed().copy.build());
    assertTrue(copyA.dir.isDirectory());
  }

  @Test
  public void aSetupCancelledOrUnfinishedLeavesNothing() throws Exception {
    ServerStore store = new ServerStore(tmp.getRoot(), fetcher);
    ServerStore.NewServer cancelled = store.begin(TestServer.ADDRESS);
    cancelled.store.download(TestServer.ADDRESS, cancelled.store.fetchManifest(TestServer.ADDRESS));
    store.discard(cancelled);
    assertArrayEquals(new String[0], children(serversDir()));
    assertNull(store.current());

    ServerStore.NewServer unfinished = store.begin(TestServer.ADDRESS);
    unfinished.store.download(TestServer.ADDRESS, unfinished.store.fetchManifest(TestServer.ADDRESS));
    new ServerStore(tmp.getRoot(), fetcher);
    assertArrayEquals("Deleted when the store opens", new String[0], children(serversDir()));
  }

  @Test
  public void switchingAndAccounts() throws Exception {
    ServerStore store = new ServerStore(tmp.getRoot(), fetcher);
    ServerStore.Server first = add(store, TestServer.ADDRESS, true);
    ServerStore.Server second = add(store, OTHER, false);
    assertTrue(store.setCurrent(second.id));
    assertFalse(store.setCurrent("nope"));
    store.setAccounts(first.id, List.of("bob", "alice"));
    store.setAccounts("nope", List.of("nobody"));

    ServerStore reopened = new ServerStore(tmp.getRoot(), fetcher);
    assertEquals(second.id, reopened.current().id);
    assertEquals(List.of("bob", "alice"), reopened.server(first.id).accounts);
    assertEquals(List.of(), reopened.serverAt(OTHER).accounts);
  }

  @Test
  public void removingAServerDeletesItsCopyAndTheNextOneTakesOver() throws Exception {
    ServerStore store = new ServerStore(tmp.getRoot(), fetcher);
    ServerStore.Server first = add(store, TestServer.ADDRESS, true);
    ServerStore.Server second = add(store, OTHER, false);
    assertNull(store.remove("nope"));

    assertEquals("Not the one in use", second, store.remove(second.id));
    assertEquals(first, store.current());
    assertArrayEquals(new String[]{first.id}, children(serversDir()));

    ServerStore.Server third = add(store, OTHER, false);
    assertEquals("The one in use", first, store.remove(first.id));
    assertEquals(third, store.current());
    assertEquals(third, store.remove(third.id));
    assertNull(store.current());
    assertEquals(List.of(), new ServerStore(tmp.getRoot(), fetcher).servers());
    assertArrayEquals(new String[0], children(serversDir()));
  }

  @Test
  public void theSingleServerOfOlderVersionsIsKept() throws Exception {
    // As the app was: a WebAppStore at the root.
    WebAppStore legacy = new WebAppStore(tmp.getRoot(), fetcher);
    legacy.use(TestServer.ADDRESS, legacy.download(TestServer.ADDRESS, legacy.fetchManifest(TestServer.ADDRESS)));
    assertTrue(new File(tmp.getRoot(), "tmp-leftover").mkdirs());

    ServerStore store = new ServerStore(tmp.getRoot(), fetcher);
    ServerStore.Server server = store.current();
    assertEquals(TestServer.ADDRESS, server.url);
    assertEquals("b1", store.store(server.id).installed().copy.build());
    assertArrayEquals(new String[]{"servers", "servers.json"}, children(tmp.getRoot()));
    assertEquals(List.of(server), new ServerStore(tmp.getRoot(), fetcher).servers());
  }

  @Test
  public void anUnreadableOldInstallIsForgotten() throws Exception {
    Files.write(new File(tmp.getRoot(), "state").toPath(), "server=https://notes.example.com\ncopy=copy-gone\n".getBytes(StandardCharsets.UTF_8));
    ServerStore store = new ServerStore(tmp.getRoot(), fetcher);
    assertNull(store.current());
    assertArrayEquals(new String[]{"servers"}, children(tmp.getRoot()));
    assertArrayEquals(new String[0], children(serversDir()));
  }
}
