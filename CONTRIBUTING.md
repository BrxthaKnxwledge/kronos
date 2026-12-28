# Contributing to Kronos

Kronos is a paper-only analyzer: no orders, no keys, no real-money
trading, no guaranteed calls. The 29-factor brain, Quiet Zone cap, and
graded history are never rewritten — new predictive ideas earn weight
through shadow evidence and owner approval, and unavailable inputs stay
weight 0 and labeled, never invented.

## Commit identity (use a GitHub noreply email)

Future commits must not carry a personal email address in public
history. Use your GitHub noreply address:

```bash
git config user.name "BrxthaKnxwledge"
git config user.email "<your-github-id>+BrxthaKnxwledge@users.noreply.github.com"
```

Your numeric GitHub ID and exact noreply address are shown in GitHub
Settings → Emails ("Keep my email addresses private"). Enabling that
setting also makes GitHub reject pushes that would expose a private
email. Existing history is **not** rewritten to change old author
emails — this guidance applies to new commits only.

## Before proposing a change

```bash
bun install --frozen-lockfile
bun run typecheck
bun run test
bun run build
```

Browser smoke test (needs Playwright Chromium):
`bunx playwright install chromium && bun run test:browser`.

Never commit secrets, `.env` files, databases, backups, or webhook
URLs. See `SECURITY.md`.
