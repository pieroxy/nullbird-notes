# Config

Administration › **Config** edits the server's settings, saved to `config.json`: HTTP port and address, trusted proxies, secure cookie, days of logs to keep, and the largest note.

- They apply when the service restarts: the page says what's waiting for it.
- **Seen forwarding requests** lists addresses sending `X-Forwarded-For` without being trusted: your reverse proxy belongs in **Trusted proxies**.
- The data folder can't be changed here: moving it is a migration.
