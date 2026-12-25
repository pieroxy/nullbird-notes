package net.pieroxy.nullbird.mail;

import javax.net.ssl.KeyManagerFactory;
import javax.net.ssl.SSLContext;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.KeyStore;
import java.security.PrivateKey;
import java.security.cert.Certificate;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;
import java.security.spec.PKCS8EncodedKeySpec;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.logging.Level;
import java.util.logging.Logger;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Builds the STARTTLS {@link SSLContext} from PEM files, and rebuilds it whenever one of them
 * changes on disk (certificate renewal): checked on each {@link #get()}, which costs only a few
 * file stats. A renewal that fails to load (e.g. caught mid-write) keeps the previous context in
 * use and is retried on the next call.
 * <p>
 * Copied from MOM's smtp-sink-core: a fix here likely applies there.
 */
public class TlsContextProvider {
  private final static Logger LOGGER = Logger.getLogger(TlsContextProvider.class.getName());
  private final static Pattern PRIVATE_KEY = Pattern.compile("-----BEGIN PRIVATE KEY-----(.*?)-----END PRIVATE KEY-----", Pattern.DOTALL);
  private final static char[] KEYSTORE_PASSWORD = new char[0];

  private final File certFile;
  private final File chainFile;
  private final File keyFile;
  private SSLContext context;
  private X509Certificate certificate;
  private long loadedFingerprint;

  /**
   * Loads the files right away: a misconfiguration fails here rather than at the first STARTTLS.
   *
   * @param chainFile null: the chain, if any, is in {@code certFile}.
   */
  public TlsContextProvider(File certFile, File chainFile, File keyFile) throws IOException, GeneralSecurityException {
    this.certFile = certFile;
    this.chainFile = chainFile;
    this.keyFile = keyFile;
    this.loadedFingerprint = fingerprint();
    load();
  }

  public synchronized SSLContext get() {
    long current = fingerprint();
    if (current != loadedFingerprint) {
      try {
        load();
        loadedFingerprint = current;
        LOGGER.info("TLS certificate reloaded.");
      } catch (Exception e) {
        LOGGER.log(Level.WARNING, "Could not reload the TLS certificate, keeping the previous one.", e);
      }
    }
    return context;
  }

  /** The server's own certificate, as last loaded. */
  public synchronized X509Certificate certificate() {
    get();
    return certificate;
  }

  /** Changes whenever any of the files' modification time or size does. */
  private long fingerprint() {
    long h = 17;
    for (File f : new File[]{certFile, chainFile, keyFile}) {
      if (f == null) continue;
      h = h * 31 + f.lastModified();
      h = h * 31 + f.length();
    }
    return h;
  }

  private void load() throws IOException, GeneralSecurityException {
    List<Certificate> chain = new ArrayList<>(readCertificates(certFile));
    if (chainFile != null) chain.addAll(readCertificates(chainFile));
    if (chain.isEmpty()) throw new GeneralSecurityException("No certificate found in " + certFile);
    PrivateKey key = readPrivateKey(keyFile);

    KeyStore keyStore = KeyStore.getInstance("PKCS12");
    keyStore.load(null, null);
    keyStore.setKeyEntry("mail-in", key, KEYSTORE_PASSWORD, chain.toArray(new Certificate[0]));
    KeyManagerFactory kmf = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());
    kmf.init(keyStore, KEYSTORE_PASSWORD);
    SSLContext ctx = SSLContext.getInstance("TLS");
    ctx.init(kmf.getKeyManagers(), null, null);
    context = ctx;
    certificate = (X509Certificate) chain.get(0);
  }

  private static List<? extends Certificate> readCertificates(File file) throws IOException, GeneralSecurityException {
    byte[] pem = Files.readAllBytes(file.toPath());
    return new ArrayList<>(CertificateFactory.getInstance("X.509").generateCertificates(new ByteArrayInputStream(pem)));
  }

  static PrivateKey readPrivateKey(File file) throws IOException, GeneralSecurityException {
    String pem = Files.readString(file.toPath(), StandardCharsets.US_ASCII);
    Matcher m = PRIVATE_KEY.matcher(pem);
    if (!m.find()) {
      throw new GeneralSecurityException(file + " is not an unencrypted PKCS#8 key (\"BEGIN PRIVATE KEY\"). "
          + "Convert it with: openssl pkcs8 -topk8 -nocrypt -in " + file + " -out privkey-pkcs8.pem");
    }
    PKCS8EncodedKeySpec spec = new PKCS8EncodedKeySpec(Base64.getMimeDecoder().decode(m.group(1)));
    for (String algorithm : new String[]{"RSA", "EC", "Ed25519"}) {
      try {
        return KeyFactory.getInstance(algorithm).generatePrivate(spec);
      } catch (GeneralSecurityException ignored) {
        // Not this algorithm: try the next one.
      }
    }
    throw new GeneralSecurityException("Unsupported private key algorithm in " + file + " (RSA, EC and Ed25519 are).");
  }
}
