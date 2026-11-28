# Universe package v1

A package is JSON with `format: "unmatt-universe"`, `schemaVersion: 1`, a stable `id`, human-readable `name`, `version`, authorship/provenance, and the existing engine data structures:

- `taxonomy`: groups and categories, preserving category IDs and policy semantics.
- `assets`: instrument identifiers, labels, kinds, risk classifications, currency/hedge information and optional provider symbol mapping.
- `memberships`: links between instruments and categories, with priority and enabled state.

The initial package is [unmatt-global.unmatt-universe.json](../data/unmatt-global.unmatt-universe.json): 168 instruments and 35 categories exported from the existing selected universe. It contains no prices, historical data, ETF holdings, personal records or API credentials.

An import is validated before a single SQLite transaction installs it in the active project. Duplicate instrument identifiers, invalid ISIN checksums, orphan links, duplicate assignments, malformed classifications, unsupported schema versions and credential fields are rejected. The previous universe survives rejected imports. An import clears executable-universe caches.

The internal set/taxonomy identifiers are normalized to the engine’s existing identifiers. The package ID/version/hash remain separate provenance and are saved with each generated portfolio. Importing a new universe does not rewrite old generated proposals.

The universe is global or specialized according to its author; the format has no Europe-only restriction. The financial engine still decides eligibility, risk, feasibility, currency compatibility, architecture and quantities. The file is data, never executable code or an override of the engine’s safety checks.

Updates to the universe are separate from app updates. Exchanging JSON files is included in phase one. The existing universe-management application can later edit this same package structure without replacing the portfolio engine.
