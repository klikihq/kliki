# Backup and restore

If you installed with `install.sh`, the commands are in `~/kliki`. In a copy of the source code they are in
`scripts/`: type `scripts/backup.sh` where this page says `~/kliki/backup.sh`, and the same for `restore.sh`.

## Back up

```sh
~/kliki/backup.sh
```

This writes `~/kliki/backups/<date>.tar` with the database, the uploaded files and `.env`. Give a file
name to put it elsewhere: `~/kliki/backup.sh /mnt/backup/demos.tar`. The app is paused while it runs, so
everything in the file belongs together. With many files this can take minutes; people see the page wait.

**Keep the file private.** It contains everything: demos, leads, accounts, your settings, and the secret that
opens saved AI keys and webhook secrets. It isn't encrypted. Store a copy on another machine.

Every night at 3, with `crontab -e` (old files aren't deleted for you):

```
0 3 * * * $HOME/kliki/backup.sh
```

**After restoring an older backup,** demos that lost a cloned voice since then have its sound again, and the voice is
listed as if it had not been taken back. It can't speak, because the provider deleted it. Ask the person to take it back
again under **My voice**.

Not in the file:

- in a copy of the source code: your `.env` file, if you made one. Copy it yourself. The sign-in secret is in
  the backup;
- pictures in S3, when `STORAGE_DRIVER=s3`. Use your provider's own backup or versioning, and restore both
  to about the same moment.

## Check a backup

```sh
~/kliki/restore.sh ~/kliki/backups/2026-12-24-030000.tar --check
```

This reads the whole file and loads the database into a temporary place. Nothing changes.

## Restore

```sh
~/kliki/restore.sh ~/kliki/backups/2026-12-24-030000.tar
```

**This replaces everything on the server.** It asks first; `--yes` skips the question. The app stops while it
runs. The backup is checked before anything is replaced; if it is damaged or incomplete, the app starts
again with what was there. You need free disk space for a second copy of your data.

Your settings come back too, except those of this computer: the address (`APP_URL`), the port and the
database password stay as they are. The settings from before are kept in `.env.before-restore`.

**On a new server:** run the installer, then restore. You don't need to create an administrator first. Then set
`APP_URL` in `~/kliki/.env` if you use your own domain, and run `docker compose up -d` there. In a copy of the
source code, copy your `.env` first. A backup from a newer version is refused.

**If only `.env` is lost** and the data is still there, take it out of a backup:

```sh
tar -xOf your-backup.tar env > ~/kliki/.env && chmod 600 ~/kliki/.env
```

A backup from an older version is accepted; the app then updates the database when it starts, as in any
upgrade.

People who signed in after the backup was made have to sign in again.

## Is this tested?

Yes, on every change. `scripts/test-restore.sh` and `scripts/test-install.sh` fill a test installation, back it
up, delete it with all its data, start an empty one, restore, and compare every row, every file and the secrets.

## Without Docker

Stop the app, then copy three things: the database (`pg_dump --format=custom`), the folder in
`STORAGE_LOCAL_PATH`, and `AUTH_SECRET` from your `.env`. Restore all three together.
