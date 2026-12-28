<p align="center"><img src="resources/notes/logo.png" alt="Notes" width="400"></p>

# nullbird notes

A simple, self-hosted note-taking application. Its sync handles concurrent edits and always shows
its state. License: GPLv3.

Edits made on several devices are always merged, never dropped. Where two devices changed the same
words, both versions are kept, one after the other, below the line
`[Auto-merged below: watch out for duplicated text]`.

## Layout

| Path | What |
|---|---|
| `src/notes-core` | Java backend: embedded Tomcat, JSON API, JSON files on disk. Its modules: `common` (what the apps share), `notes` (the Notes app), `tasks` (the Tasks app, not finished: off by default), `server` (starts everything, builds the runnable jar). |
| `src/notes-webapp` | Web UI: TypeScript + mithril. Bundled into the jar. In `src`: `common` (what the apps share), `notes` (the Notes app), `tasks` (the Tasks app, not finished). |
| `src/notes-ios` | iOS app (Swift). See its README. |
| `src/notes-mac` | macOS app (Swift). See its README. |
| `src/notes-apple` | The Apple apps' shared Swift code and its tests. See its README. |
| `src/notes-android` | Android app (Java). See its README. |
| `docs` | The native apps' design, the privacy policy. |
| `resources/notes`, `resources/tasks` | Each app's logo and icon, and their sources. |
| `resources/notes/store` | The stores' sample notes and screenshots. |
| `deploy` | systemd unit. |

The web UI's icons are copied from [Lucide](https://lucide.dev) (ISC and MIT licenses, see
`src/notes-webapp/src/common/licenses/lucide.txt`).

The web UI's API types and calls (`src/notes-webapp/src/common/ts/auto/`) are generated from the
backend's Java classes during the Maven build: never edit them.

## Build

Each release's jar is on the [Releases](https://github.com/pieroxy/nullbird-notes/releases) page,
and its Docker image is `ghcr.io/pieroxy/nullbird-notes`. To build it yourself instead, with Java
17+, Maven, Node.js and git:

```
mvn package
```

Produces `src/notes-core/server/target/notes-core-<version>.jar`.

## Quick start

With Java 17+ and a release's jar:

```
mkdir notes
java -jar notes-core-<version>.jar hash-password
```

Write `notes/credentials.json` from `credentials.example.json`, with the printed object as
`password`. Then:

```
java -jar notes-core-<version>.jar notes
```

and open http://localhost:8080. The notes are stored in `notes/data`. Chrome and Firefox accept the
session cookie, HTTPS-only by default, on `localhost`; for other browsers, or to reach the server
over plain HTTP from another machine, write `{"secureCookie": false}` in `notes/config.json`.

## Run

```
java -jar notes-core-<version>.jar <configDir>
```

`<configDir>` holds:

- `config.json` (optional, see `config.example.json`). Admins can also edit it in Administration >
  Config, except `dataFolder`; either way, it's read at startup only, so changes apply at the next restart.
  - `httpPort`: the port of Notes; defaults to 8080.
  - `tasksPort`: the port of the Tasks app, still being built; without it, Tasks is off. Same accounts
    as Notes, its own logins. A Markdown list pasted into its "Add a task" field makes one task per line.
  - `address`: the interface to listen on; blank for all.
  - `dataFolder`: relative to `<configDir>`; defaults to `data`.
  - `trustedProxies`: IPs or CIDR ranges of reverse proxies whose `X-Forwarded-For` is believed.
  - `secureCookie`: the session cookie travels over HTTPS only; defaults to `true`. Set it to `false`
    to serve over plain HTTP, or nobody can log in.
  - `keepLogFiles`: days of logs to keep; defaults to 30, `0` keeps them forever.
  - `maxNoteSizeMb`: the largest note, its images included (see Images); defaults to 10. Larger
    requests are refused with HTTP 413.
- `credentials.json` (required, see `credentials.example.json`): one entry per user. It is re-read
  when it changes, so there's no need to restart after adding or removing a user. Usernames are
  lowercase letters, digits, `.`, `_` and `-`. `"admin": true` gives a user the Administration
  pages, where admins add users and reset their passwords. Users added there also get `email`
  (optional) and `createdAt`.

To get the `password` object for a user:

```
java -jar notes-core-<version>.jar hash-password
```

Several accounts can be logged in on one browser (Settings > Accounts): each tab shows one of them,
with its own notes and device settings. A login lasts until 30 days without use. Sessions survive
restarts: they're kept in `<dataFolder>/sessions.json`, which holds only hashes of the session
cookies. Deleting it logs everyone out.

`<dataFolder>/format.json` holds the version of the data's format. On startup, data in an older
format is migrated; data in a newer one (written by a later version) stops the server: going back
to an older version needs a backup made before the upgrade.

The server stops cleanly on SIGTERM. Run one server per data folder.

### With systemd

```
useradd --system --home-dir /var/lib/nullbird-notes notes
mkdir -p /opt/nullbird-notes /var/lib/nullbird-notes
cp notes-core-<version>.jar /opt/nullbird-notes/notes-core.jar
cp deploy/nullbird-notes.service /etc/systemd/system/
```

Write `/var/lib/nullbird-notes/credentials.json` (and optionally `config.json`), then:

```
chown -R notes:notes /var/lib/nullbird-notes
systemctl enable --now nullbird-notes
```

### With Docker

The image is tagged with each version, and `latest`, for amd64 and arm64 (ARM servers, a Raspberry Pi
with a 64-bit OS).

```
docker run --rm -it ghcr.io/pieroxy/nullbird-notes hash-password
```

`/config` is the config directory. The container runs as uid 10001, which must own it. Without HTTPS
in front of it, `notes/config.json` needs `{"secureCookie": false}`.

```
mkdir notes          # then write notes/credentials.json
chown -R 10001 notes
docker run -d --name notes --restart unless-stopped -p 8080:8080 -v "$PWD/notes:/config" ghcr.io/pieroxy/nullbird-notes
```

To build the image yourself: `mvn clean package` (the image takes the only jar in `target`), then
`docker build -t nullbird-notes .` from the repository's root.

## Upgrade

Back up, replace the jar (or `docker pull` the image and recreate the container), restart. The
data is migrated on startup if needed.

## Backups

Administration > Backups makes them on its own: a zip in a folder of the server, every hour or every
day, only if something changed since the last one, the oldest beyond a number deleted. The folder
must exist, outside the data folder, empty or with backups only: Notes checks it can write, read and
delete a file there before activating, and never creates it, so a drive that isn't mounted makes the
backup fail (logged as SEVERE, shown on that page) rather than fill the server's disk. With Docker,
it must be in a mounted volume. The settings are in `config.json`:

```json
"backup": { "folder": "/mnt/backups/notes", "every": "DAILY", "keep": 14 }
```

`every` is `HOURLY` or `DAILY`; without `backup`, there are none. Each zip, named
`notes-backup-<UTC date and time>.zip`, holds `config.json`, `credentials.json` and the data folder's
`format.json`, `users` and `fonts` (as `data/...`), each user's notes and tasks copied while no change can be written to them.
It holds secrets (password hashes, two-step verification secrets, the SMTP password): it's readable
by the server's user only, keep it that way.

To restore one, with the server stopped: unzip it into the config directory (`data/` goes to
`<dataFolder>` if it's elsewhere), then follow steps 2 and 3 below.

To make them yourself instead, mind that copying the files while the server runs can capture a note
half written: either stop the server while copying (a few seconds; devices retry on their own), or
copy from a filesystem snapshot (ZFS, btrfs, LVM): the server reads it like data left by a power
cut, which is always consistent.

Copy `<configDir>` and `<dataFolder>`. `<dataFolder>/tomcat`, `<dataFolder>/webapp-ui` and
`<dataFolder>/webapp-tasks-ui` are recreated on startup, `<dataFolder>/logs` is only logs, `<dataFolder>/imports` only files waiting to
be imported (emptied on startup).

```
systemctl stop nullbird-notes
tar -czf /backups/notes-$(date +%F).tar.gz -C /var/lib \
  --exclude=nullbird-notes/data/tomcat --exclude=nullbird-notes/data/webapp-ui \
  --exclude=nullbird-notes/data/webapp-tasks-ui --exclude=nullbird-notes/data/logs \
  nullbird-notes
systemctl start nullbird-notes
```

To restore, with the server stopped:

1. Put the backup in place.
2. Delete every `<dataFolder>/users/*/*/sync.json`: devices then sync again from scratch.
3. Start the server.

A backup made by an older version may be in an older data format. Put it in an empty data folder, and
it's migrated on startup; over newer data, the server refuses to start. In step 2, a backup made up to
version 1.5.1 has `<dataFolder>/users/*/user.json` instead.

Edits a device hadn't synced yet are kept and merged. Edits synced after the backup was made are
lost, on the devices too.

## Export and import

In Settings > Your notes, each user can export their notes as a .zip file laid out as
Simplenote's export, and import one: this app's or Simplenote's, the .zip file or the
`source/notes.json` in it (up to 64 MB, 100,000 notes).

The import first shows what it would do, then waits for the user to run it or cancel (for 15
minutes at most). It only adds notes, with their dates, tags, trashed state and options (starred,
Markdown, fixed-width font, no line wrap: each a field of the note set to true, as Simplenote's
`pinned` and `markdown`). The starred notes' order isn't exported. It skips:

- a note the user already has: same ID (whatever its text), or same text (whatever its ID);
- a note larger than `maxNoteSizeMb`.

Simplenote's notes get new IDs; this app's keep theirs, so importing the same file twice imports
nothing the second time. The logs get a line per note of the file, with its ID there: imported
(INFO), skipped as already there along with the existing note's ID (INFO), or skipped as too large
(WARNING).

## Appearance and fonts

In Settings > Appearance, each user chooses the text size, the spacing, and the fonts: for the
interface, the notes, and fixed-width text. These are kept per device and per account, never
synced: a phone and a desktop each have their own.

The fonts to choose from are those an admin installs, in Administration > Fonts: one to four files
per font (regular, bold, italic, bold italic), WOFF2, WOFF, TTF or OTF, 5 MB each at most. A
variable font covers every weight in one file, so a regular file and an italic one are enough. The
browser fakes the styles missing, not as well. Install only fonts whose licence allows it: their
files are served to every logged-in user.

A font chosen is downloaded to the device at once, to work offline. A font deleted, or changed, is
dropped from a device the next time it's online: it goes back to the default font.

The files are in `<dataFolder>/fonts`, with their list in `fonts.json`.

The emoji button, by the note's, opens a picker with a search. By default it shows on computers
only: phones and tablets have emojis on their keyboard. Appearance has it shown or hidden instead.
Its list comes from Unicode, in `src/notes-webapp/src/common/ts/editor/EmojiData.ts`; to update it for a
new Unicode release, see `src/notes-webapp/scripts/emoji-data.mjs`.

## Images

An image pasted (unless the clipboard also holds text, as a spreadsheet's copy does) or dropped
into a note, or picked with the formatting stripe's Image button (in a browser only, for now), is
shrunk on the device to 2048 pixels at most, re-encoded as WebP, or PNG
for flat colors, and stored in the note's text as a Markdown image with a data URL. It syncs, merges
and is kept in the history and exports like the rest of the text, and counts toward `maxNoteSizeMb`.
The editor shows it as a thumbnail and its size, the rendered view as the image; a click shows it
full screen.

## Browsers

Chrome and Edge 111, Firefox 119, Safari 16.4 (macOS and iOS), or later.

An older browser gets a message saying so instead of the app. On iOS, the version of Safari is the
version of iOS: 16.4 or later. Other browsers on iOS (Chrome, Firefox...) use Safari's engine, so
the same applies to them.

## Install as an app, offline

Served over HTTPS (or on localhost), the web app can be installed: the install icon in Chrome or
Edge's address bar, "Install app" in Chrome's menu on Android, Share > "Add to Home Screen" on iOS
(which then asks to log in once more: the installed app has its own storage).

It then also opens without the server, on the notes of the account last used on that device:
edits are kept on the device and synced once the server is back. If the session ended meanwhile
(expired, or logged out by a password change), the login page shows then, and the edits are sent
after logging in. Logging out removes that account's notes from the device, and offline start
with them. Over plain HTTP, browsers allow neither: the app works online only.

## Native apps

The iOS and Android apps run this web app, downloaded from the server and kept on the device, so
they open offline. Each can connect to several servers. They talk HTTPS only, with a certificate
the device trusts. Their design is in `docs/native-apps.md`.

## Behind a reverse proxy

- Set `trustedProxies` to the proxy's address, and `secureCookie` to `false` if it serves plain HTTP.
- Over HTTPS, have the proxy send `Strict-Transport-Security`: the server can't know the site is
  served over HTTPS, so it doesn't.
- Clients wait for changes with requests held open up to 25 s: the proxy's read timeout must be
  longer (nginx's default of 60 s is fine).
- The proxy's own request body limit must allow twice `maxNoteSizeMb`.

## Incoming mail

Administration > Mail in turns on an SMTP server that receives mail, saved as `mailIn` in
`config.json` and applied at once. Users then create addresses in My Account > Mail to note: each
is `<random id>@<domain>` with tags of its own, and anyone who knows it can send it notes. The
domain is the first accepted domain, or the host name if there's none; its MX record points to this
server or to the front server relaying to it.

- An HTML mail becomes a Markdown note, its subject as a heading; a plain-text one, a note following
  its tags and the user's default. Attachments and images are left out, and the note says how many.
- `allowedFrom`: the IPs or CIDR ranges allowed to connect; blank lets anyone in. Behind a front
  SMTP server, list it, and turn on the PROXY protocol if it sends one, to log the senders' IPs.
- Port 25 needs root, or under systemd `AmbientCapabilities=CAP_NET_BIND_SERVICE` in the unit. With
  Docker, listen on 2525 and publish it: `-p 25:2525`.
- STARTTLS: a certificate and key in PEM, and optionally its chain; relative paths are from
  `<configDir>`. A renewed certificate is picked up on its own.
- An address takes at most 100 mails a UTC day, counted from the last restart; later ones are
  deferred, and the sending server tries again.

## Logs

In `<dataFolder>/logs`, rotated at midnight, with older days compressed to lz4 and deleted after
`keepLogFiles` days:

- `log.txt`: everything logged (application, Tomcat). Archives are `log.txt.1.lz4` (yesterday),
  `log.txt.2.lz4`, etc.
- `access-yyyy-MM-dd.log`: one line per HTTP request, in the Combined Log Format followed by the
  response time. Query strings of `/api/` calls are left out.

Read an archive with `lz4 -dc log.txt.1.lz4`.
