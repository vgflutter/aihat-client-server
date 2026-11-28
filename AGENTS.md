# Working on Unmatt Local

This repository is a local desktop application, not the deployed Unmatt website.
Read README.md and docs/ARCHITECTURE.md before changing engine integration.

- Preserve actual portfolio generation, validation, whole-share execution, FX and risk policies.
- Keep personal files, credentials, financial records and test artifacts out of Git.
- Never seed provider credentials into the distribution. Live provider tests are opt-in.
- Changes to local persistence require recovery, atomicity and project-isolation tests.
- Keep `npm run typecheck`, `npm test`, `npm run build` and browser QA passing.
- Test desktop packaging after changing startup, filesystem handling or dependencies.
- Do not claim Windows installation or signed updates were verified without evidence from a Windows build or signed release.
- Full universe editing and concurrent enterprise deployments remain separate future work.
