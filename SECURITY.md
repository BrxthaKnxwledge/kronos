# Security Policy

Kronos is a paper-only BTC 15-minute analyzer. It places no orders, holds
no exchange keys, and trades no real money. Public feeds only.

## Supported versions

Only the current `main` branch is supported. The GitHub Pages static
preview is a UI preview of an older build; it is not a supported release
and has no server, record, or alerts.

## Reporting a vulnerability

Please report security issues privately through GitHub's private
vulnerability reporting for this repository (Security tab → "Report a
vulnerability") when available. If that is not available, open a GitHub
issue with a minimal description and **no secrets** — never paste tokens,
webhook URLs, passwords, database files, or backup files into an issue,
a commit, or a pull request. Backups contain the VAPID private key and
push subscription secrets; treat them as credentials.

Useful reports include: what you did, what happened, and the commit or
build version shown in the app footer.

## Scope notes

- The standalone server requires HTTP Basic auth (`AUTH_USER` +
  `AUTH_PASSWORD`) and refuses to start without it, unless
  `ALLOW_UNAUTHENTICATED=1` is set explicitly for local development.
  Exposing an unauthenticated instance is a deployment error, not a
  supported configuration.
- Push subscription management requires the per-device owner token.
- Discord webhook URLs are stored only on the user's device
  (localStorage); none is embedded in this repository.

## Commit identity

Future commits should use a GitHub noreply email address so personal
email addresses stay out of public history. See `CONTRIBUTING.md`.
Existing history is not rewritten.
