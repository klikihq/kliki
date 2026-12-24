# Security

## Report a problem privately

Please don't open a public issue. On this repository's page choose **Security → Report a vulnerability**.
Only the maintainers can read what you send there.

Helpful to include: the version or commit, what an attacker could do, and the steps to show it. Please try
it only on your own installation, never on someone else's.

You'll get an answer in the report itself. We'll agree with you when to make it public and will name you in
the release notes if you want. This is a small project without a bounty programme.

## Supported versions

Only the newest release gets security fixes.

## Check what you downloaded

Releases after 0.2.0 carry a signed proof that this repository's Release workflow built them. With the
[GitHub CLI](https://cli.github.com):

```sh
gh attestation verify install.sh --repo klikihq/kliki
gh attestation verify oci://ghcr.io/klikihq/kliki/web:<version> --repo klikihq/kliki
```

## For people who run a server

- Put it behind HTTPS, and read [docs/self-hosting.md](docs/self-hosting.md) before you set `TRUST_PROXY`.
- Update soon after a release that mentions security. See [docs/upgrading.md](docs/upgrading.md).
- Keep [backup files](docs/backup.md) private: they hold everything, including the secret that opens saved
  keys.
- `ALLOW_PRIVATE_NETWORK=true` and `BROWSER_SANDBOX=off` each remove a protection.
  [docs/configuration.md](docs/configuration.md) says which.
