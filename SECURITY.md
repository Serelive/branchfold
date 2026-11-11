# Security policy

## Supported versions

Branchfold is an experimental project. Security fixes target the current `main` branch and the website built from it. Older snapshots and development branches do not receive separate security backports. Update a locally loaded VS Code extension from the latest fixed source and rebuild it.

## Reporting a vulnerability

Use **Security → Advisories → Report a vulnerability** on [the repository](https://github.com/Serelive/branchfold/security/advisories) if that option is available. Private reporting has not yet been confirmed as enabled. If it is unavailable, open an issue asking the maintainer for a private reporting channel, without including vulnerability details, exploit code, or sensitive data.

In the private report, include the affected commit or deployed URL, host (browser or VS Code), reproduction steps with synthetic data, expected impact, and any suggested fix. Avoid including personal task documents, credentials, or unrelated files.

The maintainer will assess the report, coordinate a fix, and discuss disclosure with the reporter. This project currently offers no guaranteed response time or bug bounty. Please allow time for a fix before publishing exploit details.

## Scope

Relevant issues include unintended file access or writes, script execution through imported task content, exposure of task data, and bypasses of document-save conflict protections. Ordinary UI bugs belong in GitHub issues.

Test only your own documents, browser profiles, and systems. Use disposable fixtures for destructive cases. The app stores browser tasks locally and the extension can save a selected project document; keep exports or version-control backups of important work.
