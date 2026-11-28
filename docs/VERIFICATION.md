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

## GitHub Actions verification

The [cross-platform checks](https://github.com/vgflutter/aihat-client-server/actions/runs/46088011972) passed on **Windows, macOS and Linux** at commit `40e61a4`: TypeScript, all 1,694 automated tests, production build and runtime dependency audit. Linux also passed the browser QA (23 checks without the private live-result fixture).

The [desktop pipeline](https://github.com/vgflutter/aihat-client-server/actions/runs/46088012263) produced macOS and Windows installers. Its **packaged Windows application startup check passed**: it launched the actual bundled executable, displayed the local dashboard, opened API settings and the 168-instrument universe, and checked renderer isolation. This does not exercise the interactive Windows installer wizard or a signed update.

The [published preview v0.1.0-preview.1](https://github.com/vgflutter/aihat-client-server/releases/tag/v0.1.0-preview.1) was built at `3abcc2f`. Its [release pipeline](https://github.com/vgflutter/aihat-client-server/actions/runs/46088539715) and [cross-platform checks](https://github.com/vgflutter/aihat-client-server/actions/runs/46088537313) all passed, including another Windows packaged execution check. Downloadable macOS ARM64 and Windows x64 installers include SHA-256 checksums. The public manifest was checked against GitHub asset digests; Windows asset names are normalized to match update metadata. Packaging alone is kept distinct from the native execution checks above.

## Explicitly authorized live provider check

The existing credentials were read only into memory. The check created a synthetic investor profile, generated a portfolio against the **full bundled 168-instrument universe**, saved it locally and reopened it. The resulting proposal contained **3 holdings with a total target weight of 100%** and a pinned universe package/hash. Both profile and generation endpoints returned HTTP 200.

The synthetic archive was removed afterward. Provider credentials were not written into the application archive or repository. A private, ignored result fixture was used to verify the rendered proposal; browser QA itself blocks provider access. This confirms the integration path, not future model behavior, financial suitability or investment performance.

## Distribution limits

- macOS build is a local unsigned preview. Signing/notarization and a real signed update must be exercised before stable distribution.
- Windows packaged execution passed on a GitHub-hosted Windows runner. Interactive installation on a personal Windows computer and a signed update remain to be exercised.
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
