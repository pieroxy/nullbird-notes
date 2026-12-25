# Store material

- `sample-notes.json`: 13 invented notes, in Simplenote's export format, which the import reads
  (Settings › Your notes › Import). A starred welcome note lists what to try. Used for the store
  screenshots, and for the App Store reviewer's demo account. Its note IDs are fixed, so importing it
  again adds nothing.
- `screenshots.mjs`: the store screenshots, from a local server with these notes, as the native apps
  show them (the web app told it's native, at the device's size, under its status bar):
  - App Store, iPhone 6.1" or 6.3", 1206 × 2622: `out/iphone-*.png`;
  - App Store, iPhone 6.9", 1320 × 2868: `out/iphone-6.9-*.png`;
  - App Store, iPad 13", 2064 × 2752: `out/ipad-*.png`;
  - App Store, Mac, 2880 × 1800, the app's window on a plain background: `out/mac-*.png`;
  - Google Play, phone, 1080 × 1920: `out/android-[0-9]-*.png`;
  - Google Play, 7" and 10" tablet, 1200 × 1920: `out/android-tablet-*.png`;
  - Google Play, feature graphic, 1024 × 500: `out/android-feature.png`.

  Google Play's 512 × 512 icon is `src/notes-webapp/src/notes/icons/icon-512.png`.

## Taking the screenshots

With Java, Node and Chrome, from this folder:

```
mvn -f ../../../pom.xml package -DskipTests
mkdir -p server
echo '{"httpPort": 8099, "address": "127.0.0.1", "secureCookie": false}' > server/config.json
echo demo-pass-123 | java -jar ../../../src/notes-core/server/target/notes-core-*.jar hash-password > server/password.json
echo "{\"users\": [{\"username\": \"alex\", \"password\": $(cat server/password.json)}]}" > server/credentials.json
java -jar ../../../src/notes-core/server/target/notes-core-*.jar server
```

Then, in another terminal:

```
npm install
node screenshots.mjs          # all of them
node screenshots.mjs ipad     # only those whose name has "ipad"
```

It logs in as `alex`, imports the sample notes (once), and writes the files to `out/`. Change the
server, user or browser with `NOTES_URL`, `NOTES_USER`, `NOTES_PASSWORD` and `CHROME` (default
`/usr/bin/google-chrome`). Use a server of its own: the import adds the notes to the account.

The notes are dated November 2026, and the status bar says 9:41, Sat Nov 28.
