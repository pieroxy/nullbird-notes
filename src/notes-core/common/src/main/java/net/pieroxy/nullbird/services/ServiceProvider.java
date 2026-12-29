package net.pieroxy.nullbird.services;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Hosts the running services and manages their lifecycle. {@link #init()} topologically sorts them
 * by declared {@link Service#getDependencies()}, then for each in turn calls
 * {@link Service#init(IServiceProvider)} (scoped to what it declared, see {@link #scopedFor}) and
 * {@link Service#start()}. {@link #destroy()} stops them in the reverse of that order.
 */
public class ServiceProvider implements IServiceProvider {
  private final List<Service> services;
  private final Map<Class<? extends Service>, Service> byType = new HashMap<>();
  private final List<Service> startedInOrder = new ArrayList<>();

  /** @param services one of each class, in any order. */
  public ServiceProvider(Service... services) {
    this.services = List.of(services);
    for (Service service : services) {
      if (byType.put(service.getClass(), service) != null) {
        throw new IllegalArgumentException(service.getClass().getSimpleName() + " is given twice");
      }
    }
  }

  @Override
  public <T extends Service> T get(Class<T> type) {
    Service service = byType.get(type);
    if (service == null) throw new IllegalStateException(type.getSimpleName() + " is not a registered service");
    return type.cast(service);
  }

  public void init() {
    for (Service service : ServiceOrdering.topologicalOrder(services)) {
      service.init(scopedFor(service));
      service.start();
      startedInOrder.add(service);
    }
    for (Service service : startedInOrder) service.allStarted();
  }

  public void destroy() {
    for (int i = startedInOrder.size() - 1; i >= 0; i--) {
      startedInOrder.get(i).destroy();
    }
  }

  /**
   * A view exposing only the services {@code service} declared via {@link Service#getDependencies()};
   * anything else throws.
   */
  IServiceProvider scopedFor(Service service) {
    Set<Class<? extends Service>> allowed = Set.copyOf(service.getDependencies());
    return new IServiceProvider() {
      @Override
      public <T extends Service> T get(Class<T> type) {
        if (!allowed.contains(type)) {
          throw new IllegalStateException(service.getClass().getSimpleName() + " accessed " + type.getSimpleName()
              + " without declaring it in getDependencies()");
        }
        return ServiceProvider.this.get(type);
      }
    };
  }
}
