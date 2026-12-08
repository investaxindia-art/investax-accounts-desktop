# Investax Accounts for Windows

Desktop app (Electron) for accounts.investaxindia.com: installer with desktop and Start-menu icons,
automatic updates, printing with a saved quick-print printer (thermal receipts), downloads to the
Downloads folder, keyboard shortcuts (Ctrl+N invoice, Ctrl+B bill, Alt+H/S/P/I/K/G/R to move around),
and a "No internet" screen with Retry.

- Every push to `main` builds `Investax-Accounts-Setup-<version>.exe` (GitHub Actions, Windows) and puts it,
  with `latest.yml`, on the `desktop-latest` release.
- accounts.investaxindia.com serves those files: `/download/windows` for new installs and
  `/desktop/update/...` for automatic updates (needs `GITHUB_DESKTOP_TOKEN` and `GITHUB_DESKTOP_REPO` in its `.env`).
- To release an update: bump `version` in `package.json` and push.

The installer is not code-signed yet, so Windows SmartScreen asks "More info → Run anyway" on first install.
