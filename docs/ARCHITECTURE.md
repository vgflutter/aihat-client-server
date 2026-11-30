# Architecture and migration

The existing financial engine is the implementation, not a reference rewritten into a different generator. Upstream source commits are recorded in [upstream-versions.json](upstream-versions.json).

## Runtime

`apps/desktop/main.cjs` owns the Electron window, OS-protected credential encryption key, update integration and lifecycle. A Node utility process starts `scripts/runtime.cjs`, which owns Next, Express and local storage. The window has no Node integration and is sandboxed with context isolation. External HTTPS links open in the system browser.

`apps/client` retains Unmatt’s investor and portfolio screens, BFF normalization, proposal presentation, charts, import review, contribution, adaptation and rebalance flows. New local screens cover projects, provider settings, universe exchange, backups and comparisons. Server rendering remains bundled for this preview; converting all screens to a static SPA is not required to run independently.

`apps/server/src` retains the dependency closure of the financial routes, including original regression tests. Academy, brokers, expert requests, billing, central authentication, editorial jobs and avatar services are not mounted or bundled as product surfaces.

## Local repository

`packages/local/database.cjs` stores document records in SQLite using sql.js, with query/update/aggregation evaluation by Mingo. This intentionally bounded compatibility adapter reuses the existing engine’s repository contract; it is not a general MongoDB server. Supported operations are tested: find/projection/sort/limit, joins, insert/update/replace/delete, conditional upsert, uniqueness and synchronous transactions. Unsupported calls fail rather than return successful placeholders.

Writes use private temporary files, fsync and atomic replacement. A process lock prevents concurrent processes opening one archive. Expired portfolio creation locks are ignored on recovery. This design targets personal/project archives; large multioperator deployments should use a dedicated server repository adapter, not expose the desktop process.

Each project has a synthetic local identity, independent investor profile and a separate universe namespace propagated through AsyncLocalStorage. Execution caches are also separated by project. Portfolio ownership filters remain enforced. LLM and data credentials are installation-wide. Changing projects clears pending browser session state. A document-bound request header preserves the displayed project when another browser tab changes the shared selection cookie; the server validates it and propagates it through server rendering and BFF calls.

Portfolio creation stores the universe package and hash in its metadata. Updating a saved result retains the previous result, input and metadata in `portfolio_revisions`. The comparison screen can compare current proposals or the preceding revision. These versions document the generated proposal and do not constitute a brokerage transaction ledger.

## Provider configuration

The existing OpenAI Responses integration and original purpose-to-model routing are retained. The UI configures credentials only; it has no model selector or global override. `risk_profile`, `portfolio_chat` and `interest_rates_check` use `gpt-5-mini`; construction, adaptations, rebalance and diagnosis use `gpt-5.6-terra`. Old saved model preferences and inherited `UNMATT_AI_MODEL` values are ignored without removing credentials. The connection check verifies access to every model required by the same routing table. Provider abstraction beyond OpenAI is future work; an API described as “OpenAI compatible” is not automatically compatible with the retained engine.

EODHD identification, pricing, FX, composition, history and cache logic are retained. No additional provider keys are required for the included financial workflows. Availability still depends on each provider’s plan.

Credential values are never returned by the settings API. Desktop encryption uses an OS-protected master key; Node/browser mode uses a private local master-key file. Backups contain document data only, never the credential files. Restore authenticates the backup before replacing records and first creates an encrypted recovery copy.

## Authentication boundary

The process listens only on loopback. A one-use launch capability creates an HTTP-only SameSite=Strict cookie in browser mode. Desktop mode sets the cookie through Electron. Host and Origin checks reject DNS rebinding and cross-origin requests. BFF requests use short-lived signed tokens including project identity; backend routes validate project existence and identity.

This is single-operator local authentication, not enterprise identity management. The main application and imported files cannot enable privileged Electron APIs in the renderer.

## Distribution

macOS/Windows use the same client/server code. Native CI builds the platform installer and runs packaged execution checks on macOS and Windows. macOS previews explicitly use an ad-hoc identity with hardened runtime disabled; full bundle signatures and the app inside the DMG must pass strict codesign verification. This proves bundle integrity, not Apple Developer ID trust or notarization. Stable distribution requires a Developer ID identity, hardened runtime, notarization and an exercised signed update path. Do not bypass the strict bundle checks for a preview. Updating dependencies and rebuilding Electron remains an ongoing maintenance requirement.

Mobile generation is future work. This repository does not claim that the Node runtime can be copied unchanged onto iOS/Android. Contracts and policy modules can be shared with a later mobile or dedicated server runtime.
