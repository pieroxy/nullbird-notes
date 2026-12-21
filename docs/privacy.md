# Privacy policy

Last updated: December 12, 2026

Nullbird Notes is a self-hosted notes app: the server that keeps your notes is run by you, or by
someone you trust, such as your employer or a friend. This policy covers the Nullbird Notes apps for
iOS and Android, and the Nullbird Notes server software.

## The developer collects nothing

The apps send nothing to the developer of Nullbird Notes. They contain no analytics, no tracking, no
advertising and no third-party SDKs.

## What the apps do with your data

- **Server address.** The app asks for the address of a Nullbird Notes server and keeps it on your
  device.
- **Your notes and account.** The app sends your notes, your login and your settings only to that
  server, over HTTPS. It keeps a copy of your notes on your device so that they're available
  offline.
- **The web app.** The app downloads its interface from that server and keeps it on your device.
- **Images.** An image you add to a note becomes part of it, and goes where the note goes. The app
  first shrinks it on your device; a photo is re-encoded, which removes its metadata, such as its
  location.
- **Password protected notes.** The app encrypts their text with your vault password before
  sending or storing it: the server, and the device's storage, only get it encrypted. Their title
  isn't encrypted.
- **Links.** Links in your notes open in your device's browser.

Removing a server from the app, or uninstalling the app, deletes its data from your device.

## The server

Whoever runs the server you connect to has access to the data on it: your notes, your account, and
the server's logs, which record the IP addresses and times of requests. Their own privacy practices
apply to that data. Ask them if you have questions about it.

A note you publish is visible to anyone who has its link, until you unpublish it.

If the server receives mail, anyone who knows one of your mail-to-note addresses can add notes to
your account, until you delete the address. The server's logs record the IP address each mail came
from.

## Children

The apps aren't directed at children, and the developer collects no data from anyone.

## Changes

Changes to this policy are published at this address, with a new date at the top.

## Contact

Questions about this policy: open an issue at https://github.com/pieroxy/nullbird-notes/issues.
