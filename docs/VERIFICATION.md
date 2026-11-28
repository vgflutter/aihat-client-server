# Preview verification — 2026-11-28

This is an installable preview, not a claim of completed regulatory review or a signed stable release.

## Completed locally

| Check                           | Evidence                                                                                                                                                                                                                                    |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TypeScript                      | Passed for the complete retained client and the new local screens                                                                                                                                                                           |
| Financial engine regression     | 86 suites, **1,678 tests passed**                                                                                                                                                                                                           |
| Local repository/API regression | **16 tests passed**: persistence/reopen, BSON identities/dates, joins, unique locks, project and cache separation, tab-bound contexts, universe validation, credential encryption, backup recovery, revisions and fund-metric normalization |
| Production build                | Next.js production build passed; all retained financial pages and BFF routes compiled                                                                                                                                                       |
| Browser QA                      | **24 checks passed**, desktop 1440×1000 and responsive 390×844; settings, secret non-disclosure, universe exchange, project changes, two-tab context safety, investor/wizard, real-result presentation, encrypted backup and overflow       |
| Native macOS package            | Packaged application launched and closed successfully on Apple Silicon with **Electron 45.5.0 / Node 24.22.3**; local client/server, universe table and provider-settings screen verified; renderer has no Node or process access           |
| macOS installer                 | DMG and ZIP preview produced locally; no signing identity was available                                                                                                                                                                     |
| Runtime dependency audit        | `npm audit --omit=dev`: **0 known vulnerabilities**                                                                                                                                                                                         |
| Lint                            | No errors. Warnings remain in retained upstream React effects/memoization and are tracked separately from the migration. New runtime and exchange code is formatted with Prettier.                                                          |

## Explicitly authorized live provider check

The existing credentials were read only into memory. The check created a synthetic investor profile, generated a portfolio against the **full bundled 168-instrument universe**, saved it locally and reopened it. The resulting proposal contained **3 holdings with a total target weight of 100%** and a pinned universe package/hash. Both profile and generation endpoints returned HTTP 200.

The synthetic archive was removed afterward. Provider credentials were not written into the application archive or repository. A private, ignored result fixture was used to verify the rendered proposal; browser QA itself blocks provider access. This confirms the integration path, not future model behavior, financial suitability or investment performance.

## Distribution limits

- macOS build is a local unsigned preview. Signing/notarization and a real signed update must be exercised before stable distribution.
- Windows checks and installer generation are configured in GitHub Actions. A Windows build is not equivalent to testing installation and execution on a Windows computer.
- Single-operator local projects are supported. A shared enterprise service with simultaneous operators, roles and central administration is future work.
- The full universe-management interface and native mobile packages are future phases.
- OpenAI is the implemented LLM provider. Changing vendors requires a tested adapter.

## Reproduction

```sh
npm ci
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:e2e
npm run dist:dir
npm run test:desktop
```

`test:desktop` defaults to the macOS ARM64 package path; set `UNMATT_DESKTOP_EXECUTABLE` for another packaged executable. Live checks require the explicit opt-in documented in README and may incur provider costs.

Private test artifacts, credentials, SQLite archives and installer binaries are ignored by Git. Screenshots committed under `docs/images` show only synthetic demonstration data.
