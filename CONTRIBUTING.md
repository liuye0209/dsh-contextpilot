# Contributing

Thanks for helping improve DSH ContextPilot.

## Development requirements

- Windows or another Node.js environment with Node 20 or newer.
- PowerShell 7 for validating the install and uninstall scripts.
- No external runtime dependency is required.

## Local checks

```powershell
npm test
npm run check
npm pack --dry-run
```

Keep tests deterministic and local. Do not include real DSH credentials, user memories, runtime logs, `.dsh` data, or generated `.tgz` files in commits.

For real CLI integration, follow [docs/DSH-INTEGRATION.md](docs/DSH-INTEGRATION.md), then run `node scripts/verify-dsh.mjs` with an installed official CLI and a dedicated `DSH_HOME`. The runner writes synthetic test data. Never use a personal production home; publish only the selected sanitized check fields, not raw logs or credentials.

## Changes to the DSH adapter

Use only public services that can be verified against a DSH installation. Do not patch DSH binaries or rely on private context-builder internals. If a public hook is unavailable, document the limitation and keep the pure engine callable through the HTTP API.

## Pull requests

Explain the user-visible behavior, list verification commands, and call out any compatibility limitation. Add or update tests when changing memory, retrieval, compression, persistence, or route behavior.
