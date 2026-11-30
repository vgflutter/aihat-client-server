# Preview verification — updated 2026-11-30

This is an installable preview, not a claim of completed regulatory review or a signed stable release.

## Completed locally

| Check                           | Evidence                                                                                                                                                                                                                                    |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TypeScript                      | Passed for the complete retained client and the new local screens                                                                                                                                                                           |
| Financial engine regression     | 87 suites, **1,688 tests passed**                                                                                                                                                                                                           |
| Local repository/API regression | **18 tests passed**: persistence/reopen, BSON identities/dates, joins, unique locks, project and cache separation, tab-bound contexts, universe validation, credential encryption, backup recovery, revisions and fund-metric normalization |
| Production build                | Next.js production build passed; all retained financial pages and BFF routes compiled                                                                                                                                                       |
| Browser QA                      | **26 checks passed**, desktop 1440×1000 and responsive 390×844; settings, secret non-disclosure, universe exchange, project changes, two-tab context safety, investor/wizard, real-result presentation, encrypted backup and overflow       |
| Native macOS package            | Packaged application launched and closed successfully on Apple Silicon with **Electron 45.5.0 / Node 24.22.3**; local client/server, universe table and provider-settings screen verified; renderer has no Node or process access           |
| macOS installer                 | 0.1.1 DMG and ZIP produced with complete ad-hoc signatures; strict bundle and mounted-DMG verification passed; no Apple Developer ID certificate is available                                                                               |
| Runtime dependency audit        | `npm audit --omit=dev`: **0 known vulnerabilities**                                                                                                                                                                                         |
| Lint                            | No errors. Warnings remain in retained upstream React effects/memoization and are tracked separately from the migration. New runtime and exchange code is formatted with Prettier.                                                          |

## GitHub Actions verification

The [cross-platform checks](https://github.com/vgflutter/aihat-client-server/actions/runs/46088011972) passed on **Windows, macOS and Linux** at commit `40e61a4`: TypeScript, all 1,694 automated tests, production build and runtime dependency audit. Linux also passed the browser QA (23 checks without the private live-result fixture).

The [desktop pipeline](https://github.com/vgflutter/aihat-client-server/actions/runs/46088012263) produced macOS and Windows installers. Its **packaged Windows application startup check passed**: it launched the actual bundled executable, displayed the local dashboard, opened API settings and the 168-instrument universe, and checked renderer isolation. This does not exercise the interactive Windows installer wizard or a signed update.

The [published preview v0.1.0-preview.1](https://github.com/vgflutter/aihat-client-server/releases/tag/v0.1.0-preview.1) was built at `3abcc2f`. Its [release pipeline](https://github.com/vgflutter/aihat-client-server/actions/runs/46088539715) and [cross-platform checks](https://github.com/vgflutter/aihat-client-server/actions/runs/46088537313) all passed, including another Windows packaged execution check. Downloadable macOS ARM64 and Windows x64 installers include SHA-256 checksums. The public manifest was checked against GitHub asset digests; Windows asset names are normalized to match update metadata. Packaging alone is kept distinct from the native execution checks above.

## macOS installation regression — 2026-11-30

The downloaded 0.1.0 app in `/Applications` carried only an incomplete linker ad-hoc signature (`Identifier=Electron`, no sealed resources). `codesign --verify --deep --strict` failed with “code has no resources but signature indicates they must be present”. Direct executable startup tests had missed this; they were not a Gatekeeper/downloaded-installation test.

Version 0.1.1 explicitly requests a complete ad-hoc signature and disables hardened runtime for this preview. `verify:mac` now rejects the old bundle, verifies all nested code and sealed resources in the rebuilt app, verifies the disk image and mounts it read-only to verify the enclosed app. Packaging fails on verification failure. Desktop QA also verifies the signature before launching, and CI now runs native execution checks on macOS as well as Windows.

Local checks passed: TypeScript, 16 archive/API tests, 86 engine suites / 1,678 tests, production build, strict app/DMG signature verification and packaged native execution. The first launch test timed out during startup after the signature identity changed; after a normal first launch, the subsequent isolated run passed. The corrected local bundle was installed in `/Applications`, verified again and visibly opened on the dashboard. The previous app was retained in the ignored `artifacts/install-backup` directory. User archives and credentials were not replaced. No global Gatekeeper setting or quarantine override was applied. This is not evidence of notarized distribution on another computer.

The [0.1.1 preview release](https://github.com/vgflutter/aihat-client-server/releases/tag/v0.1.1-preview.1) is published from `b5055f4`. Both the [cross-platform checks](https://github.com/vgflutter/aihat-client-server/actions/runs/46392959599) and [installer pipeline](https://github.com/vgflutter/aihat-client-server/actions/runs/46392962313) passed. The macOS runner independently passed strict bundle/DMG verification and packaged native execution with 168 instruments and renderer isolation. Windows packaged execution also passed. All three public installer URLs and their SHA-256 manifest entries were verified after publication. The old release now identifies its macOS defect and points to 0.1.1.

## Automatic model routing — 0.1.2, 2026-11-30

The model input and global model setting were removed. The original engine mapping is restored: `gpt-5-mini` for risk-profile commentary, portfolio chat and interest-rate checks; `gpt-5.6-terra` for construction, adaptations, rebalance and diagnosis. Visual import keeps its original Terra model. Existing encrypted credentials remain usable; old model preferences and inherited `UNMATT_AI_MODEL` overrides have no effect. The connection check verifies access to every unique model in the engine routing table.

Local validation passed: TypeScript, **18 local/API tests**, **86 engine suites / 1,679 tests** (1,697 automated tests total), production build, **26 browser checks**, strict app/DMG signature verification and packaged macOS execution. Regression checks cover the legacy encrypted settings format, key preservation, rejected model access, absence of the GUI input/request field and purpose-specific routing despite an old global override. Native QA uses its own temporary user-data directory. The unit/browser/native suite does not call paid providers. A separate explicitly authorized live check passed with the restored routing: `gpt-5-mini` for the synthetic profile (HTTP 200), `gpt-5.6-terra` for generation (HTTP 200), **2 saved holdings with total target weight 100%**, pinned universe and successful archive retrieval. The temporary synthetic archive was removed and credentials were not persisted. Browser QA was then repeated against this Terra result fixture and all 26 checks passed.

The installed application was replaced with 0.1.2 and verified separately with an isolated user-data directory. Existing credential files were checked byte-for-byte unchanged during installation; the preceding application is retained in the ignored backup folder. The [0.1.2 code checks](https://github.com/vgflutter/aihat-client-server/actions/runs/46511563130) passed on Windows, macOS and Linux. The [installer pipeline](https://github.com/vgflutter/aihat-client-server/actions/runs/46511566872) passed Windows packaged execution; at this verification snapshot the macOS packaging job remains queued for a GitHub runner. The local macOS app and DMG have already passed signature, installation and execution checks. The workflow publishes downloadable preview assets automatically after both packaging jobs succeed; this snapshot does not claim that 0.1.2 release assets are already published.

## Profile error diagnosis and recovery — 0.1.3, 2026-11-30

A real installed instance failed authentication: the configured OpenAI credential received HTTP 401 for both required model metadata checks. This was an authentication failure, not evidence of exhausted credit or a scoring failure. With explicit user approval, the credential was replaced through the local encrypted-settings API using an existing credential already verified in live tests. The same checks then returned HTTP 200 for both models. No API key, personal questionnaire answers or raw upstream response was copied into this repository.

The API now provides distinct safe messages for authentication, quota/spend limits, rate limits, model permissions, timeout and transport failures. The profile service preserves these messages; both investor-profile modal and portfolio wizard display them instead of replacing all failures with generic network/save errors. The model routing, scoring and construction policies are unchanged.

Validation: TypeScript, **18 local/API tests**, **87 financial/API suites / 1,688 tests** (1,706 automated tests total), production build, **26 browser checks**, strict app/DMG signature verification and packaged macOS execution passed. A separate browser regression exercises missing configuration, HTTP 401, quota exhaustion and successful recovery through the real BFF/backend with a simulated provider; responses survive retry and are saved after recovery. No paid provider calls are made by that regression. The active application was left open while its credential was corrected. A subsequent user-triggered retry emitted the successful profile-save event. The app was then stopped through its normal shutdown channel, the temporary diagnostic hooks/debugger were removed, and 0.1.3 was installed with the previous app retained as a backup. Credential-file contents were unchanged by that software update. Packaged execution of the installed copy passed, and a read-only archive snapshot confirmed the recently saved profile remained present without inspecting personal answers or classifications. The active local version is 0.1.3.

The [0.1.3 preview](https://github.com/vgflutter/aihat-client-server/releases/tag/v0.1.3-preview.1) is published from `5cdd901`. Its [cross-platform code checks](https://github.com/vgflutter/aihat-client-server/actions/runs/46519931439) passed on macOS, Windows and Linux, including the new profile error/recovery browser test. The [desktop pipeline](https://github.com/vgflutter/aihat-client-server/actions/runs/46519935887) passed packaged native execution on both platforms and published the installers. The first Windows packaging attempt hit the existing 5-second timeout in a filesystem audit regression; rerunning the failed job passed without changing application logic or weakening assertions. All public installer URLs and SHA-256 manifest entries were verified. No personal profile or credential was included in these assets.

## Earlier authorized live provider check — 2026-11-28

The existing credentials were read only into memory. The check created a synthetic investor profile, generated a portfolio against the **full bundled 168-instrument universe**, saved it locally and reopened it. The resulting proposal contained **3 holdings with a total target weight of 100%** and a pinned universe package/hash. Both profile and generation endpoints returned HTTP 200.

The synthetic archive was removed afterward. Provider credentials were not written into the application archive or repository. A private, ignored result fixture was used to verify the rendered proposal; browser QA itself blocks provider access. This confirms the integration path, not future model behavior, financial suitability or investment performance.

## Distribution limits

- macOS 0.1.1 and later have a complete ad-hoc signature, not a trusted Apple Developer ID identity. It is not notarized. Downloaded builds may still require per-app macOS approval; the locally built application was installed and opened successfully. Developer ID signing/notarization and a real signed update remain required for stable distribution.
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
npm run dist -- --publish never
npm run test:desktop
```

`test:desktop` defaults to the macOS ARM64 package path; set `UNMATT_DESKTOP_EXECUTABLE` for another packaged executable. Live checks require the explicit opt-in documented in README and may incur provider costs.

Private test artifacts, credentials, SQLite archives and installer binaries are ignored by Git. Screenshots committed under `docs/images` show only synthetic demonstration data.
