# zudo-doc 19.3.1 / zfb 10.2.0 / Node 26.15+ — 2026-12-26

Tracker: https://github.com/Takazudo/zudo-case/issues/171. Base: `main` at `baf58f4d0d5173bd54b53714a590de80202673f1`. One branch and one PR to `main`. No CAD regeneration, price, revision, supplier or approval change; `production_approved` stays `false`. Earlier records are unchanged history.

## Selected versions (frozen 2026-12-26)

| Package | Before | Selected | Spec |
| --- | --- | --- | --- |
| @takazudo/zudo-doc | 10.0.3 | 19.3.1 | `^19.3.1` |
| @takazudo/zudo-doc-history-server | 10.0.3 | 19.3.1 | exact |
| create-zudo-doc (scaffold source) | 10.0.3 | 19.3.1 | not installed; `scripts/setup.mjs` default |
| @takazudo/zfb, zfb-runtime, zfb-md-wasm | 6.0.1 | 10.2.0 | exact |
| @types/node | 22.20.4 | 26.6.12 | `^26.6.12` |

All are npm `latest`. The Node floor moves from 24 to 26.15.0, which zudo-doc and the history server require; CI and deploy use 26.15.1. pnpm 10.30.3, TypeScript 5.9, Wrangler, zod and `tools/cf-docs` are unchanged. Integrities and tag commits: `.handoff/maintenance-scaffold-19.3.1.json`.

## Changes this required

- `pages/docs/[[...slug]].tsx`: the 19.3.1 scaffold file. zfb 8 and zudo-doc 15 replaced the global content snapshot with a per-request content view.
- `src/chrome-bindings.js`: the zudo-block-v2-7U40HP editorial navigation is registered through `routeBindings`; a route context can no longer be created at module level. `src/navigation/` is unchanged.
- `scripts/setup.mjs`: default CLI 19.3.1. The Node floor is now compared as a full version, so 26.0–26.14 and prereleases of 26.15.0 are rejected; a test covers this.
- `tests/printed-navigation.test.mjs`: fixtures use `id`, the new entry field. No assertion was removed.
- `scripts/verify-case-navigation.py`: three button names follow the new Japanese labels.
- `scripts/run-site.mjs`: `check` no longer links `public/` into its run folder. In zfb 10.2.0 the only reader of that link was the scan for authored `.tsx`/`.jsx` files, which skips it with warning ZB038 because the target is outside the run folder. `public/` has no such files. `build` and `dev` do not warn, keep the link, and still copy or serve all of `public/`.

## Decisions

- pnpm settings live in `pnpm-workspace.yaml`. `.npmrc` held only `trust-policy-exclude`; the new scaffold drops the file and writes `trustPolicyExclude`. pnpm 10.30.3 reads that key (an invalid value there stops the install). It also adds the upstream `@takazudo/*` exemption, which is wider than before: with an inherited `trustPolicy: no-downgrade`, first-party packages are not checked. zfb publishes its macOS packages without npm provenance since 6.1.0, so an install under that policy would otherwise be refused. The policy is not set in this repository. `onlyBuiltDependencies` stays because pnpm 10 uses it; `allowBuilds` is for pnpm 11 and later.
- The per-run source mirror in `run-site.mjs` stays. It gives build and check a fixed input snapshot and separates simultaneous dev servers; removing it is neither small nor needed.
- `reserveTocSpace` keeps the upstream default.
- Unused here, so no migration: `findInPage`, `claudeResources`/`codexResources`, tags, `routes-src` imports, Cloudflare adapter, automatic logo and favicon.

## Visible changes

- On desktop, pages without headings keep the empty table-of-contents column, so their text and tables are narrower (693 px instead of 1016 px at 1440 px), like other pages.
- Home page category trees have connected lines, and the toggle for nested groups is on the left of the label.
- Sidebar filter, open/close/hide buttons, heading links and breadcrumbs have Japanese text or labels.
- Upstream changes that do not show on the checked pages: the footer moves to the bottom of short pages, and links into another header section get a marker. No built page contains that marker.

## Verification (Node 26.15.1, pnpm 10.30.3)

- `pnpm install --frozen-lockfile` and every command of the CI `check` job passed. `tests/fitfix-pcb-materials.test.mjs` needs Python 3.12, as CI pins; with Python 3.13 its byte comparison fails regardless of this change.
- Old and new builds: the same 183 pages and 67 search URLs. All 337 heading IDs match. The text of 161 of 163 docs pages is identical; the other two are the setup and maintenance pages edited here. All 205 `public/` files are in `dist/`, byte for byte.
- Chromium, 1440 and 390 px, light and dark, 12 pages, built site and `pnpm dev`: no horizontal overflow and no console errors. Header case menu, mobile menu, Japanese search and page refresh after an edit work. `verify-case-navigation.py` passed 425 checks for each preview origin; `verify-case-viewer.mjs` passed 145 checks each for source and built bundles.

## Observation

`pnpm dev` answers 500 instead of 404 for a file that does not exist under `/files/`, for example `/files/nope.png/`. The built site answers 404, and with the previous versions dev also answered 404. zfb 10.2.0 reports a failed page render as 500, and the not-found result of the asset viewer route is treated that way. It affects only wrong URLs in local development, so nothing was changed here.

This is software and browser verification only, not physical validation.
