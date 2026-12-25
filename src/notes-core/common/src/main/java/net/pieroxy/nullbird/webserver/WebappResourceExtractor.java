package net.pieroxy.nullbird.webserver;

import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.net.JarURLConnection;
import java.net.URISyntaxException;
import java.net.URL;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.Comparator;
import java.util.Enumeration;
import java.util.jar.JarEntry;
import java.util.jar.JarFile;
import java.util.logging.Level;
import java.util.logging.Logger;

/**
 * Extracts the webapp's static files (see {@code src/notes-webapp}, built and embedded under the
 * app's WebApp#webFolder of the classpath by the Maven build) to a real directory on disk: Tomcat's static
 * file serving needs an actual docBase, not classpath resources inside a jar. Runs fresh on every
 * startup — the target directory is wiped first — so an upgraded jar's UI is never served stale.
 */
public class WebappResourceExtractor {
  private final static Logger LOGGER = Logger.getLogger(WebappResourceExtractor.class.getName());

  /** @param folder of the classpath, without slashes around. */
  public static void extract(String folder, File targetDir) throws IOException {
    deleteRecursively(targetDir);
    Files.createDirectories(targetDir.toPath());

    URL index = WebappResourceExtractor.class.getClassLoader().getResource(folder + "/index.html");
    if (index == null) {
      LOGGER.log(Level.WARNING, "No webapp resources found — did the frontend build run? (see src/notes-webapp)");
      return;
    }

    // Packaged as a jar (production) vs. run from exploded classes (tests, IDE).
    if (index.openConnection() instanceof JarURLConnection connection) {
      extractFromJar(connection, folder + "/", targetDir);
    } else {
      try {
        extractFromDirectory(new File(index.toURI()).getParentFile(), targetDir);
      } catch (URISyntaxException e) {
        throw new IOException("Could not resolve " + index, e);
      }
    }
  }

  private static void extractFromJar(JarURLConnection connection, String root, File targetDir) throws IOException {
    connection.setUseCaches(false);
    try (JarFile jar = connection.getJarFile()) {
      Enumeration<JarEntry> entries = jar.entries();
      while (entries.hasMoreElements()) {
        JarEntry entry = entries.nextElement();
        if (entry.isDirectory() || !entry.getName().startsWith(root)) continue;
        File out = new File(targetDir, entry.getName().substring(root.length()));
        Files.createDirectories(out.getParentFile().toPath());
        try (InputStream in = jar.getInputStream(entry)) {
          Files.copy(in, out.toPath(), StandardCopyOption.REPLACE_EXISTING);
        }
      }
    }
  }

  private static void extractFromDirectory(File sourceDir, File targetDir) throws IOException {
    try (var paths = Files.walk(sourceDir.toPath())) {
      for (Path path : (Iterable<Path>) paths::iterator) {
        Path relative = sourceDir.toPath().relativize(path);
        Path target = targetDir.toPath().resolve(relative.toString());
        if (Files.isDirectory(path)) {
          Files.createDirectories(target);
        } else {
          Files.copy(path, target, StandardCopyOption.REPLACE_EXISTING);
        }
      }
    }
  }

  private static void deleteRecursively(File dir) throws IOException {
    if (!dir.exists()) return;
    try (var paths = Files.walk(dir.toPath())) {
      for (Path path : (Iterable<Path>) paths.sorted(Comparator.reverseOrder())::iterator) {
        Files.delete(path);
      }
    }
  }
}
