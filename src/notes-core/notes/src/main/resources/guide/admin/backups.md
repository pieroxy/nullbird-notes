# Backups

Administration › **Backups** makes a zip of the whole server in a folder: every user's notes, the users, the settings and the fonts.

- Every hour or every day, only when something changed; the oldest beyond the number to keep are deleted.
- The folder must exist outside the data folder, and be empty or hold backups only. Notes never creates it: a drive not mounted makes the backup fail rather than fill the disk.
- The zips hold secrets (password hashes, the SMTP password): keep them readable by the server only.
- **Back up now** makes one at once. Restoring is in the README.
