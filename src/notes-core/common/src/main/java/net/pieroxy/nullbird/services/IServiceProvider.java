package net.pieroxy.nullbird.services;

/**
 * Read access to the running services. {@link ServiceProvider} implements this without
 * restriction; a {@link Service#init} receives a view narrowed to that service's own
 * {@link Service#getDependencies()} instead. Depend on this interface rather than the concrete
 * class unless you need {@link ServiceProvider#init()}/{@link ServiceProvider#destroy()}.
 * <p>
 * Only the services every app shares have a getter; an app's own come from {@link #get}.
 */
public interface IServiceProvider {
  /** @throws IllegalStateException if there's no such service, or this view doesn't expose it. */
  <T extends Service> T get(Class<T> type);

  /**
   * The app a request is for: only its API endpoints and servlets have one.
   *
   * @throws IllegalStateException outside of them.
   */
  default WebApp getApp() {
    throw new IllegalStateException("Not in an app");
  }

  /** The app's data, synced (see {@link #getApp}). */
  default SyncService getSyncService() {
    return get(getApp().syncService());
  }

  default SettingsService getSettingsService() {
    return get(SettingsService.class);
  }

  default SessionService getSessionService() {
    return get(SessionService.class);
  }

  default ClientGuardService getClientGuardService() {
    return get(ClientGuardService.class);
  }

  default NoteStoreService getNoteStoreService() {
    return get(NoteStoreService.class);
  }

  default FontService getFontService() {
    return get(FontService.class);
  }

  default WebServerService getWebServerService() {
    return get(WebServerService.class);
  }

  default SecondFactorService getSecondFactorService() {
    return get(SecondFactorService.class);
  }

  default BackupService getBackupService() {
    return get(BackupService.class);
  }

  default MailInService getMailInService() {
    return get(MailInService.class);
  }
}
