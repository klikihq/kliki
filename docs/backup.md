# Backup and restore

For the Docker setup. Run both commands in the folder with `compose.yaml`.

## Back up

```sh
scripts/backup.sh
```

This writes `backups/<date>.tar` with the database, the uploaded files and the sign-in secret. Give a file
name to put it elsewhere: `scripts/backup.sh /mnt/backup/demos.tar`. The app is paused while it runs, so
everything in the file belongs together. With many files this can take minutes; people see the page wait.

**Keep the file private.** It contains everything: demos, leads, accounts, and the secret that opens saved
AI keys and webhook secrets. It isn't encrypted. Store a copy on another machine.

Every night at 3, with `crontab -e` (old files aren't deleted for you):

```
0 3 * * * cd /path/to/this/folder && scripts/backup.sh
```

Not in the file:

- your `.env` file, if you made one. Copy it yourself;
- pictures in S3, when `STORAGE_DRIVER=s3`. Use your provider's own backup or versioning, and restore both
  to about the same moment.

## Check a backup

```sh
scripts/restore.sh backups/2026-12-24-030000.tar --check
```

This reads the whole file and loads the database into a temporary place. Nothing changes.

## Restore

```sh
scripts/restore.sh backups/2026-12-24-030000.tar
```

**This replaces everything on the server.** It asks first; `--yes` skips the question. The app stops while it
runs. The backup is checked before anything is replaced; if it is damaged or incomplete, the app starts
again with what was there. You need free disk space for a second copy of your data.

**On a new server:** get the same or a newer version, copy your `.env`, run `docker compose up -d`, then
restore. You don't need to create an administrator first. A backup from a newer version is refused.

A backup from an older version is accepted; the app then updates the database when it starts, as in any
upgrade.

People who signed in after the backup was made have to sign in again.

## Is this tested?

Yes, on every change. `scripts/test-restore.sh` fills a test installation, backs it up, deletes it with all
its data, starts an empty one, restores, and compares every row, every file and the sign-in secret.

## Without Docker

Stop the app, then copy three things: the database (`pg_dump --format=custom`), the folder in
`STORAGE_LOCAL_PATH`, and `AUTH_SECRET` from your `.env`. Restore all three together.
