# Upgrading

1. Read the [changelog](../CHANGELOG.md) from your version up to the new one. Look for **Action needed**.
2. [Make a backup](backup.md): `scripts/backup.sh`.
3. Get the new version and restart:

   ```sh
   git fetch --tags
   git checkout v0.1.0        # the version you want
   docker compose up -d --build
   ```

The app updates the database when it starts. It is unavailable for a moment. `docker compose logs web` shows
what was applied.

If `docker compose ps` doesn't say `healthy` after a minute, look at that log first.

## Going back

Database updates can't be undone, so an older version may not work with a newer database. Go back with the
backup you made in step 2:

```sh
git checkout v0.1.0          # the version you had
docker compose up -d --build
scripts/restore.sh backups/<your file>.tar
```

Between checking out the old version and restoring, the app may not start. That's expected; the restore
works anyway.

## Ready-made images

Instead of building the app yourself, you can use the images of a release. Its notes list images for amd64 and arm64. Put
those two lines in `.env`, then use this instead of `--build`:

```sh
docker compose pull web      # and "browser", if you use Record with AI
docker compose up -d
```

Change the lines at every upgrade, together with `git checkout`: the scripts and settings here must fit the
image.

## The browser recorder

An unpacked extension doesn't update itself. When the changelog mentions the recorder, download it again
from **Recorder** in the menu under your name, replace the folder's contents, and press reload on
`chrome://extensions`. Your connection stays.

## Version numbers

`0.1.1` only fixes things. `0.2.0` adds things and, until 1.0, may need you to act.
