package net.pieroxy.nullbird.services;

import net.pieroxy.nullbird.config.Configuration;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

import java.io.File;
import java.util.List;

import static org.junit.Assert.assertSame;

/**
 * {@link ServiceProvider#scopedFor}: the view a {@link Service#init} actually receives is
 * restricted to what it declared via {@link Service#getDependencies()} — see
 * {@link ServiceOrderingTest} for the topological-ordering half of the same mechanism.
 */
public class ServiceProviderTest {
  @Rule
  public TemporaryFolder tmp = new TemporaryFolder();

  private static class FakeService implements Service {
    private final List<Class<? extends Service>> dependencies;

    FakeService(List<Class<? extends Service>> dependencies) {
      this.dependencies = dependencies;
    }

    @Override
    public List<Class<? extends Service>> getDependencies() {
      return dependencies;
    }
  }

  /** Never init()ed: nothing touches disk or network. */
  private ServiceProvider buildServiceProvider() {
    SettingsService settingsService = new SettingsService(new Configuration(), new File(tmp.getRoot(), "credentials.json"), tmp.getRoot());
    return new ServiceProvider(settingsService, new SessionService(), new ClientGuardService(), new NoteStoreService(),
        new FontService(), new SecondFactorService(), new BackupService(), new MailInService());
  }

  @Test
  public void scopedViewExposesADeclaredDependency() {
    ServiceProvider serviceProvider = buildServiceProvider();
    IServiceProvider scoped = serviceProvider.scopedFor(new FakeService(List.of(SettingsService.class)));

    assertSame(serviceProvider.getSettingsService(), scoped.getSettingsService());
  }

  @Test(expected = IllegalStateException.class)
  public void scopedViewThrowsForAnUndeclaredDependency() {
    ServiceProvider serviceProvider = buildServiceProvider();
    IServiceProvider scoped = serviceProvider.scopedFor(new FakeService(List.of(SettingsService.class)));

    scoped.getSessionService();
  }

  @Test(expected = IllegalStateException.class)
  public void scopedViewWithNoDeclaredDependenciesExposesNothing() {
    ServiceProvider serviceProvider = buildServiceProvider();
    IServiceProvider scoped = serviceProvider.scopedFor(new FakeService(List.of()));

    scoped.getSettingsService();
  }

  @Test
  public void anAppsOwnServicesAreFoundByClass() {
    FakeService own = new FakeService(List.of());
    assertSame(own, new ServiceProvider(own).get(FakeService.class));
  }

  @Test(expected = IllegalStateException.class)
  public void aServiceNotRegisteredIsAnError() {
    new ServiceProvider(new FakeService(List.of())).get(FontService.class);
  }

  @Test(expected = IllegalArgumentException.class)
  public void aServiceGivenTwiceIsAnError() {
    new ServiceProvider(new FakeService(List.of()), new FakeService(List.of()));
  }
}
