# Changelog

All notable changes to this project are documented here.
Format follows [Keep a Changelog](https://keepachangelog.com/); versioning follows [SemVer](https://semver.org/) (pre-1.0: minor = features, patch = fixes).

This fork's own sections use the upstream version plus a `-smoo.<n>` prerelease suffix (`0.4.0-smoo.1`, the next fork-only change on top of `0.4.0` gets `0.4.0-smoo.2`, and so on); a bare `[x.y.z]` section is an upstream release pulled in by merge, untouched. Both kinds stay in one chronological list - the suffix alone tells you which side cut the release.

## [Unreleased]

### Fixed
- `restoreDelegation` works again: Claude Code now ships "Do not spawn agents unless the user asks." inside the Agent tool's description, for every model, where the proxy did not look. That paragraph is removed from routed requests, the drift alarm counts only requests that offer the Agent tool, and `--capture-system-prompt` writes `{ system, tools }` instead of the `system` field alone.

### Changed
- CI runs macOS on Node 24 only; Linux and Windows keep Node 20, 22 and 24.

## [0.4.1-smoo.12] - 2026-12-22

### Fixed

- fix: strip the spawn restriction from the Agent tool description
- chore(deps): bump hono from 4.13.21 to 4.13.28

## [0.4.1-smoo.11] - 2026-12-22

### Added
- Automatic model updates, on by default: the proxy routes each tier to the newest active model of its family on the published list, read at start and every hour, without a restart. The configured id is the floor. `autoUpdateModels: false` or `{ "opus": false }` in `config.json` switches it off. Provider `anthropic` only; routed requests only.
- An automatic model that the API refuses with 400, 403 or 404 is retried once on the floor id; after a 403 or 404 it is skipped until the next successful refresh.
- `/health` reports `tierModels` and `doctor` shows the model per tier with automatic or pinned.

### Removed
- The former-default tier replacement: `start` no longer swaps old default ids, `install` no longer rewrites them in `config.json`, and `doctor` no longer reports stale ids. On Vertex, an old default id now stays as configured.

### Fixed
- `stats` and the dashboard's all-opus comparison use the active price table instead of the built-in one.

### Changed
- Merged upstream v0.4.1 into the fork (released as `0.4.1-smoo.10`). The fork already carried the upstream fixes in its own `0.4.0-smoo.*` sections, so the merge keeps the fork's side of every conflict and takes only the upstream `hono` ^4.13.21 and `@hono/node-server` ^2.1.11 bumps.
- CI workflows use `actions/checkout@v7`, `actions/setup-node@v7` and `actions/upload-artifact@v7`, which run on Node 24, so the Node 20 deprecation annotation on the publish run is gone.

## [0.4.1] — 2026-11-23

Fixes ported from the [smoochy/Claude-router](https://github.com/smoochy/Claude-router) fork — thanks @smoochy.

### Security
- **The proxy refuses browser-origin requests.** Having no CORS only stopped a web page from *reading* a response. A cross-site `text/plain` POST to `/v1/messages` was still sent, and with Bedrock or Vertex it spent the operator's cloud credentials. DNS rebinding also made `/dashboard`, `/health` and `/api/last-route` readable. The new `localGuard` middleware requires a loopback `Host` (skipped when you bind a network address on purpose). It refuses any `Origin` that differs from `Host`, including `null`, and refuses `Sec-Fetch-Site: cross-site`/`same-site`. `POST /v1/messages` and `POST /api/agents` now require `Content-Type: application/json` and return 415 otherwise.
- `hono` ^4.13.21 and `@hono/node-server` ^2.1.11 pick up upstream security fixes. The lockfile also moves the transitive `fast-xml-parser` (Bedrock SDK) past GHSA-474x-hrwr-fgx4.

### Fixed
- **The daemon survives an unhandled upstream stream `error`.** `UND_ERR_SOCKET` and similar network codes are logged, and the proxy keeps serving. Any other uncaught exception still exits.
- **Memory is bounded.** The request body has a size cap. The SSE usage parser keeps only the current partial line, not the whole stream. `/dashboard` folds `history.jsonl` asynchronously in chunks instead of blocking `/v1/messages`, and the lifetime ledger is read in bounded chunks.
- **A cancelled streaming request aborts the upstream call** instead of running (and billing) to completion. The cancelled stream is recorded in history as an error.
- **`restart` no longer brings back flags removed from `config.json`.** A stale `--session-model` held in `daemon.json` used to override the config file.
- **The plugin hooks find the router anywhere in a chained `ANTHROPIC_BASE_URL`.** They probe each loopback hop's `/health`.
- **Windows:** `.cmd` spawns no longer trigger DEP0190. `winCmdLine` handles trailing backslashes, refuses `!`, and quotes a bin path that contains spaces. `install` finds a native `claude.exe` and falls back to `claude.cmd`.

## [0.4.0-smoo.10] - 2026-11-22

### Fixed
- `readLifetimeStats` now reads the history ledger in 4 MiB chunks instead of allocating one buffer the size of the whole file.
- A client that disconnects mid-stream now aborts the upstream stream instead of leaving it running, the stream controller is no longer touched after the cancel, and the cancelled stream is recorded in history as an error event.

### Changed
- `log()` in the proxy handler takes an options object instead of nine positional parameters, and the streaming path sets its `x-router-*` headers through `setRouterHeaders` instead of by hand (audit finding 5). Behaviour is unchanged; a test pins the streaming headers equal to `setRouterHeaders` output.

### Added
- `overrides.yaml` lists minimum versions for Dependabot alerts. The upstream sync writes them into the `overrides` field of `package.json`, regenerates the lockfile with `npm install --package-lock-only`, and prunes entries the upstream lockfile already satisfies (named in the commit message), so alert fixes survive a sync. Fix alerts by editing `overrides.yaml`, never the lockfile.
- Test pinning the POST `/v1/messages` request checks: a foreign Host is refused with 403, loopback JSON calls pass both guards.

## [0.4.0-smoo.9] - 2026-11-04

### Fixed

- **Security:** `@hono/node-server` updated to v2.1.6 (Renovate security update, #120).

## [0.4.0-smoo.8] - 2026-10-19

### Fixed

- **The SessionStart hook finds the router behind a chained `ANTHROPIC_BASE_URL`.** With a front proxy that carries the upstream in the path (`http://127.0.0.1:48787/bili/http://127.0.0.1:4000`) the hook probed the front proxy's port, reported "proxy not reachable" and could start a second daemon. It now collects every loopback port in the URL, last hop first, and takes the first one whose `/health` answers as `claude-router-proxy`, so the router may sit anywhere in a chain of local relays; `CLAUDE_ROUTER_PORT` still wins (#116).
- `install` (and `uninstall`) on Windows now find a native Claude Code install that ships only `claude.exe`: the CLI is run as `claude.exe` directly, falling back to the `claude.cmd` shim through cmd.exe only when the exe is not on PATH (2026-10-19). Before, the plugin step was skipped with "`claude` is not on PATH".
- `start -d` no longer writes its own pid to `daemon.json` when its child already died, which happens when a parallel `start -d` won the port and answered `/health` (2026-10-19). A stale pid there would have disabled hung-daemon replacement.
- `npm install -g @smoochy/claude-router` no longer prints `npm warn deprecated uuid@9.0.1`: the optional `@anthropic-ai/vertex-sdk` is bumped from `^0.16.0` to `^0.21.0`, which needs `google-auth-library` 10 and `gaxios` 7, neither of which depends on `uuid`. No `overrides` entry is needed. A new test pins the range and the resolved `google-auth-library` major.

### Changed

- `install` now enables `autoUpdate` for the `claude-router` marketplace through an `extraKnownMarketplaces` entry in `~/.claude/settings.json` (existing keys and an existing entry's source are kept); `uninstall` removes the entry (2026-10-19). README documents the plugin hook as the daemon's fail-guard, what is lost with `--no-policy` / `--api-only`, and that concurrent `start -d` has no lock (accepted).

### Added

- Silent daemon exits now leave a trace in proxy.log (2026-10-19): SIGHUP and SIGBREAK are logged before the daemon exits (129 / 149), and the process `exit` event logs its code. `start -d` logs `replacing pid <pid>: /health silent, log silent <n> s` and each signal it sends when it replaces a hung daemon. SIGKILL and Windows TerminateProcess stay invisible by nature; an `exit` line missing next to the last `[diag]` points at them.

## [0.4.0-smoo.7] - 2026-10-18

### Changed

- README screenshots (2026-10-18): all dashboard images in `docs/images` are recaptured from a synthetic scratch HOME (viewport 1600, device scale 2) so they show the tri-state filters instead of the old selects. `dashboard-session-filter.png` now shows the open tri-state popup with one session hidden and one only, and the new `dashboard-filter-summary.png` shows the closed bar with ellipsized summaries. Since Mode, Scope, Window and the refresh interval are now DOM popovers, the open refresh popover (`dashboard-auto-refresh.png`), the open Mode popup (new `dashboard-mode-filter.png`) and the open Window popover (new `dashboard-window-filter.png`) are real captures too, and `dashboard-observe-mode.png` shows the multi-select Mode as `≠ Route`. README alt text and filter paragraph updated.
- The Mode filter is now a tri-state multi-value filter like Tier and Model (several modes at once, hide a mode, lines without a routingMode as "Unknown"); old `mode=all` and `mode=unknown` links still work. The single-select dashboard dropdowns (Scope, Window and the refresh interval) are now popovers in the look of the tri-state filters instead of native selects: same panel, rows, hover and spacing, the current row marked with a filled dot. Picking a row replaces the value, submits the form and closes the menu; Enter and Space work on a focused row. `auto=0` still renders no refresh script.
- `RELEASING.md`: the Mac install section is confirmed accurate (no `file:` dependency, no shadowing binary), replacing the "unverified" note.
- Dashboard stat cards say what they cover: `Session` becomes `History` under scope All, and a `(filtered)` suffix appears while any filter is active.
- Lifetime Saved and Lifetime Requests are dimmed while a filter is active, with a hover note that the lifetime total is summed over the whole ledger and ignores filters.
- `claude-router init` and `install` now scaffold `sessionModel`, `tiers` (ids for the chosen provider) and `routing` (`aiTimeoutMs: 1500`, `classifyCacheSize: 500`, `allowHaikuInAgentic: true`, `passthroughHaiku: true`) into config.json, matching a hand-tuned config. Keys already in the file still win on `install`. README and `help` updated.

### Fixed

- The first `GET /dashboard` no longer blocks the event loop: lifetime stats are read from `history.jsonl` in async 4 MiB chunks (`readLifetimeStatsAsync`), concurrent loads share one pass. The `stats` CLI keeps the sync reader.
- Streaming passthrough no longer keeps the whole response in memory: usage is parsed incrementally (`SseUsageParser`), holding only the current partial line (capped at 1 MiB).
- Request bodies are capped at 32 MiB (the Messages API request limit), declared or streamed, on `/v1/messages` and the catch-all passthrough; over it the router answers 413 `request_too_large` instead of buffering and parsing it. Configurable via `HandlerConfig.maxRequestBodyBytes`.
- The daemon no longer dies when an upstream connection errors out. An `error` event on a pooled upstream stream (`UND_ERR_SOCKET`, other side closed) with no listener is an uncaught exception that `unhandledRejection` never saw; a new `uncaughtException` guard logs transport-level upstream errors and keeps serving, and still exits on any other uncaught exception.

- `claude-router start -d` replaces a hung daemon instead of failing with "Port 4000 is already in use". When `/health` stays silent for 5 s (3 probes) and the pid in `daemon.json` for that port is alive, that pid gets SIGTERM, 3 s later SIGKILL, then a fresh daemon starts. In-flight requests of the old daemon are dropped. Only the pid named in the state file is signalled, and where `/proc` exists its command line must look like claude-router. The plugin sessionstart hook already runs `start -d` when `/health` does not answer, so it takes this path with no separate watchdog; its wait for health is now long enough to cover a replacement.

### Added

- **Soak harness** (`scripts/soak/`). `node scripts/soak/soak.mjs --duration 24h` runs a real daemon against a stub upstream with a `history.jsonl`-shaped replay, periodic mid-stream upstream aborts (`UND_ERR_SOCKET`) and one forced hang that `start -d` must replace, then judges the `[diag]` lines: 0 unplanned restarts, heap under 1 GB without linear growth, event-loop lag p99 under 200 ms, hang replaced within 10 s. See `scripts/soak/README.md`.
- **Hang forensics.** The daemon writes a `[diag]` line to `proxy.log` every 30 s (event-loop lag p99/max, rss, heap used/limit, active handles by type, in-flight requests and the age of the oldest), plus one `[diag] inflight <method> <path> age=<s>` line per request open longer than 30 s. A hung loop stops the samples, so the last `[diag]` timestamp brackets the hang. It also enables Node diagnostic reports in `~/.claude-router/` on a fatal error (heap OOM) and, on POSIX, on `SIGUSR2`. Read the evidence with `claude-router logs -n 200 | grep '\[diag\]'`; dump a live daemon with `kill -USR2 <pid>`.
- **Tri-state dashboard filters** (#99). Session, tier, model, pin, reason, retry and role take several values: every value starts shown, a click hides it, a second click shows only it, and closing the popover applies the selection. The entry in the filter bar keeps its width and ellipsizes a long selection, with the full text on hover. A new value that appears in the history is listed on its own, and a plain `tier=opus` link still works. In the URL, `tier=a&tier=b` shows only those values and `tier_ne=x` hides one. This lets a haiku passthrough be hidden from the route feed and the cards without burying the routed traffic. Mode, scope and window stay single selects.
- **`routing.passthroughHaiku`.** Under `forceRoute`, requests that explicitly ask for a haiku model are forwarded unchanged and recorded as `passthrough` (saving 0) instead of being floored at sonnet, which booked every haiku background call as extra cost. Default off. It is also noted in CONTEXT.md and CLAUDE.md. The dashboard descriptions for the `passthrough` tier and the `passthrough:explicit-model` reason now cover this case.
- Tests asserting every event-derived card equals the value folded from the filtered events (role, tier, window, scope), and the new labels and dimming.

## [0.4.0-smoo.6] - 2026-10-13

### Added

- `research/2026-10-13-end-to-end-savings-smoo.md`: a reproducible end-to-end savings run of the fork as it ships (`0.4.0-smoo.5`, 5.5 pricing), 330 synthetic turns through the real CLI against a stub upstream under a scratch `HOME`. By the router's own `savedCents`: 25.0 percent against all-Opus with the coordinator pinned to opus, 47.9 percent unpinned, 0 in observe mode. The harness is inlined in the document.

### Security

- `sync-upstream.yml` hardened per the v0.4.0-smoo.5 release gate: step outputs derived from the upstream tag name (`ref`, `branch`, `target`, `newbase`) reach shell only through `env:`, never inline `${{ }}`; `actions/checkout` runs with `persist-credentials: false` and SYNC_PUSH_TOKEN is supplied only to the steps that fetch, push or call `gh` (as an `http.extraheader` passed per command, masked); the conflict agent gets `Read,Edit,Write,Glob,Grep` plus Bash limited to `git add`, `git commit`, `git status`, `git diff`, `npm ci` and `npm test`, receives no ref in its prompt (the merge message is pre-seeded, the agent runs `git commit --no-edit`) and the action itself is given `github.token` instead of the PAT.

- `sync-upstream.yml`: claude-code-action writes `github.token` into the origin remote URL in `.git/config`. The conflict agent can no longer Read, Edit or Write `.git/**` (`--disallowedTools`), and a new step resets the origin URL to the plain repository URL right after the agent step, so later steps never see the token.

### Changed

- The six dashboard screenshots in `docs/images/` are recaptured at high resolution from one scratch HOME with synthetic history and invented session names. The four filter and tooltip views are 3200 px wide (1600 px viewport at device pixel ratio 2); the two open-dropdown views (refresh interval, session filter) are real screen captures of a headed Chrome in kiosk mode at 2.4x on a 4K display, 3800 and 3840 px wide, with the native popup drawn by the OS, not composited. PNGs are losslessly re-encoded except the refresh-interval one, palette-quantized to stay under 1 MB. The session-filter alt text now also lists the No session id option.
- Removed `docs/promo.png`, an unreferenced image that still advertised the upstream install command, site and the old `--force-route` flag.

- README "What this fork adds" now shows four dashboard screenshots (overview, observe mode filter, role plus window filter, and a hover tooltip), kept in `docs/images/` and captured from a local build over synthetic history.

- README "What this fork adds" gained two more dashboard screenshots with a native dropdown open: the refresh-interval select with auto-refresh on, and the session filter with an active session. Both are real headed Chrome window captures (the OS-drawn popup is absent from CDP screenshots) over a scratch HOME with synthetic history and invented session names.

- Bedrock and Vertex default model IDs now follow the 5.5 generation like the first-party defaults (`us.anthropic.claude-{haiku,sonnet,opus}-5-5` and `claude-{haiku,sonnet,opus}-5-5`), taken from the Anthropic models overview and the AWS Bedrock model cards. The `fable` tier now resolves to the real Fable 5.1 ID (`us.anthropic.claude-fable-5-1` / `claude-fable-5-1`) instead of falling back to Opus; `docs/providers.md` lists the IDs and caveats. The IDs are documented, not checked against a live console.

- Dashboard By Role (and Tier Distribution) rows now left-align their entries with a fixed gap instead of pushing a few entries to opposite edges; many entries still wrap.

- README and `docs/` audited against the code: the fork section now describes the `routingMode` aliases and surfaces, the stale-tier-id handling (replace, warn once, rewrite on `install`, report in `doctor`), the long-context price tier and the full set of dashboard filters; the price table, config example, cache-read rates and `--force-route` references follow the 5.5 defaults, and the CLI reference lists the missing install and routing options.

- Dashboard stat cards now sit in one row grouped by theme: cost on the left (Session Cost, Session Saved, vs All-Opus, Lifetime Saved), a thin gradient divider, requests on the right (Session Requests, Lifetime Requests, Dispatch Rate, Auto-retried). Below 900px the groups stack with a horizontal divider.

- Dashboard footer is now a single line with visible dividers between refresh interval, shown count, version and theme credit; it wraps instead of overflowing at narrow widths.

- RELEASING.md step 3 now also names the `version` bump in `plugin/.claude-plugin/plugin.json`, which `plugin.test.ts` pins to `package.json`.

### Fixed

- Dashboard auto-refresh no longer jumps to the top of the page: the inline refresh script stores `scrollY` in `sessionStorage` before navigating and restores it on load (`auto=0` still runs no script).

- `publish.yml` never moved `latest` from CI: trusted publishing (OIDC) authorizes only `npm publish`, so the separate `npm dist-tag add` step failed with E401 (0.4.0-smoo.5 shipped on `smoo` only and without a GitHub Release). The version is now published straight to `latest` with `npm publish --tag latest`, and the `smoo` dist-tag is no longer set. RELEASING.md follows.

## [0.4.0-smoo.5] - 2026-10-12

### Security

- The proxy refuses browser-origin abuse. Absent CORS only stopped a web page from reading a response; a cross-site `text/plain` POST to `/v1/messages` was still sent and, with the Bedrock or Vertex provider, spent the operator's cloud credentials without any authentication, and DNS rebinding made the dashboard, `/health` and `/api/last-route` readable by a web page. New `localGuard` middleware: the `Host` header must be a loopback name (skipped when the operator deliberately binds a network address), a request carrying an `Origin` that differs from its `Host` is refused (including `null`), and so is `Sec-Fetch-Site: cross-site` or `same-site`. Claude Code, Node fetch, curl and the plugin hooks send none of these. `POST /v1/messages` and `POST /api/agents` now also require `Content-Type: application/json` (415 otherwise).

### Fixed

- `claude-router install` and `policy install` added the upstream repository as the plugin marketplace, so the orchestration plugin came from upstream instead of this fork. The marketplace source is now `smoochy/Claude-router`. Detection no longer needs that exact id: `policy status`, `policy uninstall` and `doctor` find the plugin under any `claude-router@<marketplace>` key in Claude Code's registry (so an install from another marketplace is no longer reported as "not installed") and report the marketplace. `doctor` also warns when the installed plugin version differs from the package version and suggests `claude plugin marketplace update <marketplace>`.
- `claude-router install` no longer prints Node's DEP0190 warning, and the Windows `.cmd` command line is hardened. The two Windows `.cmd` spawns (`claude` in `policy.ts`, `claude-router` in the SessionStart hook) hand the shell one command string built by `winCmdLine`, which quotes each word, rejects `"%^&|<>!` and line breaks (`!` expands inside quotes under delayed expansion), and doubles backslashes before the closing quote so `C:\My Dir\` arrives intact. The hook now quotes `CLAUDE_ROUTER_BIN` too, so a path with spaces starts the proxy. POSIX spawns are unchanged.
- `sync-upstream.yml` bumped only `package.json` and `package-lock.json`, so `npm test` failed on the plugin-version check (`plugin/.claude-plugin/plugin.json` still carried the old base) and every sync PR died before it opened. The bump step now writes the same version into `plugin.json` and commits it.
- `publish.yml` failed on the 0.4.0-smoo.5 tag with `You must specify a tag using --tag when publishing a prerelease version`: the runner's npm now refuses a prerelease without an explicit dist-tag. `npm publish` passes `--tag smoo`; the following step still points `latest` and `smoo` at the version.
- `security-gate.yml` was invalid YAML (an unquoted `default:` inside the `ref` input description), so GitHub ran it on every push with no jobs and refused `workflow_dispatch`. The description is quoted.
- `claude-router restart` no longer resurrects flags removed from `config.json` (e.g. `--session-model` pinning the coordinator): inherited `daemon.json` flags are dropped when their key is absent, null or an empty string in an existing `config.json`.

### Added

- `doctor` warns on keys in `config.json` the schema does not know (a misspelt `restoreDekegation` used to survive every reinstall unnoticed), naming the likely intended key for a near miss. Nested `roles`, `tiers` and `routing` are checked against their own keys; `agents` and `pricing` are user-keyed and not. Warn only: the file is never rewritten and the exit code does not change. The known keys are derived from the option table and `FileConfig`.
- `GET /` redirects (302, relative) to `/dashboard` with the query string kept, so opening the bare host:port no longer 404s; it used to fall through to the origin passthrough.
- `sync-upstream` workflow (daily and manual): fast-forwards `master` to upstream, and when upstream tags a newer release opens a `sync/<tag>` PR that merges it into `smoo/main`, with conflicts resolved by claude-code-action and per-hunk reasoning in the PR body. The version bump changes only the upstream base and keeps the `-smoo.<n>` counter. A non-fast-forward, an unresolvable conflict or red tests open a `sync-failure` issue and send a push notification. Helper: `scripts/sync-upstream.mjs`.
- Release security gate workflow (`security-gate.yml`): on release PRs (`release/*`) and on demand, one claude-code-action run executes the vendored `/appsec` and `/security-review` commands (`.claude/commands/`, no private marketplace reference) over the diff since the last release tag and returns one JSON verdict; HIGH or CRITICAL blocks. Failing findings get at most 2 fix commits pushed with `GATE_PUSH_TOKEN`, then a labelled issue and an optional `NTFY_URL` notification. The job summary records `total_cost_usd`. It only runs once merged to the default branch.
- Route feed `Saved` header has a hover/focus explanation (net saving, negative when the served model cost more), and the Session/Lifetime Saved popovers and the Pin header now say what the requested model is (the `model` field the client sent before routing).
- Dashboard Retry filter (`?retry=`): values are the retry reasons actually present in the history (`truncation`, `refusal`), plus a "No retry" slice, ANDed with the other filters and kept across auto-refresh.
- Every dashboard filter label has a hover/focus explanation, in the same popover style as the stat cards.

### Changed

- Package metadata and README lead: `description` names what the fork does, `contributors` credits Serhii Leniv as original author, `funding` lists Ko-fi and Buy Me a Coffee, and `keywords` gain `claude-5`, `cost-tracking`, `llm-proxy` and `model-routing`. The README gets a title and a short "What this fork adds" section, and "Other providers" and "Use as a library" moved to `docs/providers.md` and `docs/library.md`, linked from the README.
- A tier id in `config.json` that equals a former built-in default (e.g. `claude-opus-5`, `claude-sonnet-5`, `claude-haiku-4-5`; the list is `FORMER_DEFAULT_MODELS` in `model-list.ts`) is now replaced by the newest model of its family, by `created_at`, from the fetched model list, else the cache, else the built-in snapshot. Any other id is a deliberate pin and is never touched. `install` rewrites the stale ids on disk and removes a `pricing` override keyed by a replaced id; `start` swaps them in memory only and logs one warning per tier naming old and new id; `doctor` reports the same finding, also when the list came from the snapshot (it used to skip that case and only flagged ids missing from the list).
- `install`, `start` and the `config.json` scaffolded by `init` now share one set of defaults: `routingMode: route` and `restoreDelegation: true` are the option defaults themselves (previously only `install` applied them, through a Claude Code profile that also pinned the session to opus; `start` and `init` defaulted to `observe`). The install profile is gone and `install` no longer pins `sessionModel` unless `--session-model` is passed. `--routing-mode observe|off` still work, and `restoreDelegation: false` in `config.json` turns delegation restore off. `--api-only` installs now route by default too.
- `install` no longer adds the Claude Code statusline by default. `--statusline` opts in; `--no-statusline` is still accepted and does nothing. A statusline that is already installed is never removed by a re-run.
- Bumped `@anthropic-ai/sdk` from 0.39.0 to ^0.133.0 (types-only fixes: an explicit `Anthropic.Message` annotation on `finalMessage` in `src/index.ts`, `Usage` casts in two router tests). The optional `@anthropic-ai/bedrock-sdk` and `@anthropic-ai/vertex-sdk` stay on their current ranges, which accept the new SDK and now share it. This drops node-fetch, formdata-node and node-domexception, so `npm install` no longer prints the node-domexception deprecation warning; `npm audit` is clean (a lockfile refresh moved the `uuid`-affected `gaxios` to a patched resolution).
- The author, owner and repository references in the plugin manifest, marketplace manifest, `package.json`, `SECURITY.md`, `CONTRIBUTING.md` and the docs site point at `smoochy` and `smoochy/Claude-router` instead of upstream, so security reports and contributions reach the maintainer who ships this fork. `LICENSE` keeps the upstream copyright line and gains a fork line; the README credit and the sync workflow stay on upstream. The docs site drops the `og:url` that pointed at upstream's GitHub Pages.
- Every dollar amount renders with 4 decimals (dashboard, statusline, proxy log line, `stats` output) through one shared `usd()` formatter in `src/proxy/format.ts`; `savedCentsDisplay` now defaults to 4 decimals.
- `RELEASING.md` now says the security gate detects a release PR by the `version` in `package.json` rising against the base branch, not by a `release/*` head branch name. The gate files are managed centrally; no hand-maintained copy remains.
- The package is now `@smoochy/claude-router`, and `publish.yml` publishes it to npm by OIDC trusted publishing with provenance (skipped when the version exists), sets dist-tags `latest` and `smoo`, and creates or updates the GitHub Release tarball idempotently. RELEASING.md rewritten: 4229 superseded, both install paths, trusted-publisher expiry.
- README and the docs page name the package `@smoochy/claude-router` (install, `npx`, badges, links), and the README install section points at the npm and release-tarball paths.
- The Route Feed Saved header uses the shared fixed-position popover like the other feed headers, so its help is no longer clipped by the table wrapper.
- Dashboard Tier Distribution and By Role are one wrapping line of entries each (`name n (p%) $cost (p%)`) instead of bars and rows. Tiers keep `DISPLAY_TIERS` order with a colour dot and now show their cost (passthrough only above 0); roles are alphabetical in mono with a final `no role` remainder, so both rows add up to Session Requests and Session Cost. Every entry has a hover that says what lands there or where the role comes from; unknown roles appear on their own as "Custom role". Percentages are dimmed `#a9b3c6` and the passthrough name `#8b95a7`, both above 4.5:1 (pinned in the tests).
- Session Requests and Session Cost have a hover that breaks the figure down by tier and by role, and Auto-retried has one too. Every hover in the dashboard is now one popover style: the Route Feed cells, badges and `th.help` headers use `data-tip` through a single shared fixed-position popover (clamped to the viewport, flipped above near the bottom) instead of the native `title` attribute, which the page no longer contains. The header link, GitHub link, live LED and Reset filters button carry no hover.
- Dashboard filter order is now Mode, Scope, Window, Session, Tier, Model, Pin, Reason, Retry, then Role.
- The auto-refresh tick waits while a filter dropdown is open with the pointer on it; with the pointer elsewhere the refresh runs and closes the dropdown. Only mouse-opened dropdowns pause, because a native popup reports no events to the page otherwise.

## [0.4.0-smoo.4] - 2026-10-11

### Added

- Dashboard footer shows the running claude-router version, small and dim, read from the proxy process itself (the same `health.version` that `/health` reports) rather than a build-time constant.
- Per-request long-context pricing. The model list's optional `pricing_long_context` (threshold plus upper-tier prices) is read from the remote list, the cache and the build-time snapshot, and a request whose total prompt tokens exceed the threshold is costed at the upper tier (Haiku 5.5 over 100,000 tokens: $0.50/$2.50 instead of $0.10/$0.50). The prompt-token count is input plus cache reads plus cache writes, matching how Anthropic bills the tier; the comparison is strictly above the threshold, and cache reads and writes are billed at the upper tier's rates (writes stay the global 125% multiplier). `savedCents` and the dashboard figures follow, including the baseline model's own tier. Models without the field keep one price, and a malformed tier is ignored.

### Changed

- Pricing comes from a build-time snapshot of the published model list (`src/pricing-snapshot.json`, refreshed by `npm run pricing:refresh` and by the `publish` workflow before packing, which fails the build if the list is unreachable or invalid) instead of hand-written tables in `src/models.ts`. The load order stays remote list, then `~/.claude-router/model-list-cache.json`, then the snapshot (reported as source `snapshot`, formerly `built-in`).
- Ids the list does not carry (Bedrock, Vertex, dated snapshots) are priced from the newest model of the same family in the loaded list or snapshot, so legacy ids such as Opus 4.1 no longer keep a hand-kept legacy rate.
- Dashboard refresh interval is chosen from a small menu in the live pill (off, 10s, 20s, 30s, 45s, 60s) instead of an on/off click; `?auto=<seconds>` carries it, legacy `auto=1` means 10s and `auto=0` off, and Reset filters keeps the interval.
- Dashboard auto-refresh is a small inline timer script instead of a `<meta http-equiv="refresh">`: a reload tick waits while a stat-card tooltip or any `title` hint is hovered or focused, so an open tooltip is no longer wiped. `auto=0` runs no timer, and without JavaScript the page does not auto-refresh.
- The dashboard uses the Neon glass theme (palette copied once by hand from instalanding.ai/neon-glass-app-landing-page, MIT, Ray Velez; nothing is fetched at runtime): void `#05070f`, blue accents `#2f74f9` and `#52a8ff`, steel `#9fb0c8`. The four tiers have their own cool tokens decoupled from the accents (haiku `#2ee6a8`, sonnet `#22d3ee`, opus `#4f8bff`, fable `#a78bfa`) used by the tier bar and badges. The header gains a GitHub icon linking to smoochy/Claude-router, and the footer credits the theme.

### Fixed

- Dashboard "Tier Distribution" label sat against the "By Role" card: `.roles` had no bottom margin, unlike `.stats` and `.tier-shell` (26px), so it now gets the same 26px and the section rhythm no longer depends on whether By Role renders.
- The dashboard's refresh interval dropdown is readable when opened: select popups use a dark color scheme and `.live select` options take the dashboard's dark background and light text like the filter selects. The select itself no longer inherits the pill's wide letter-spacing ("off" was clipped) and is styled like the filter selects, all dropdowns use the native dark option highlight, and the header shows the title on the left with the GitHub icon then the refresh pill on the right.
- `npm run pricing:refresh` no longer drops `pricing_long_context` (the above-threshold price tier) from `src/pricing-snapshot.json`. The script keeps the field, fails closed when a tier is malformed (threshold and all five prices must be positive numbers), and takes `PRICING_SNAPSHOT_URL` / `PRICING_SNAPSHOT_OUT` overrides so a branch file can be tested. The snapshot now carries the tier for `claude-haiku-5-5`; the cost code does not read it yet.
- The dashboard footer names the active refresh interval (or says refresh is off) instead of always claiming "every 10 seconds".
- No `node.exe` console window on Windows when the plugin starts the proxy. The session-start hook launched `claude-router start -d` through a detached `cmd.exe`, which has no console, so the node it ran opened a visible one. The launcher now stays attached to the hidden console `windowsHide` creates; `start -d` still detaches the daemon itself. The same window appeared on every `npm test` run, from the autostart test.

### Removed

- The weekly `pricing-check` workflow, `scripts/check-pricing-age.mjs`, the `doctor` 90-day pricing warning and the exports `FAMILY_PRICING`, `DIVERGENT_PRICING`, `PRICING_LAST_CHECKED` and `pricingAgeDays`: with prices taken from the list there is no hand-kept table to go stale.
- Stray empty file `0` at the repository root, committed by accident with the dashboard filter work. A dead-code audit found nothing else removable without a behaviour change or upstream merge friction.

## [0.4.0-smoo.3] - 2026-10-11

### Changed

- Release tarballs are attached as `claude-router-<version>.tgz` instead of `sheruq-claude-router-<version>.tgz`: the publish workflow renames the `npm pack` output, since the `sheruq` scope is not this fork's.
- Dashboard auto-update is toggled by clicking the "live - refresh on/off" pill (pulsing green LED when on, steady red when off) instead of a checkbox, and a Reset filters button takes the checkbox's place in the filter row.
- Dashboard filters sit in a single row in route-feed column order (Scope, Window, Tier, Model, Pin, Reason, Role, Session, Mode, Auto-update); a clipped select shows its full value on hover, and the Retry header and cells explain themselves on hover.
- Dashboard stat cards keep one shape across scopes and filters: Dispatch Rate and vs All-Opus always render (`-` when empty), the cards sit in a fixed grid, session selects are width-capped, and the long explanations under Saved, Dispatch and All-Opus moved into hover/focus popovers.
- Dashboard gains Pin (honored, overridden, none) and Reason filters, and the Pin, Reason, Role and Confidence column headers and every cell in them explain themselves on hover.
- Dashboard Auto-update toggle sends a single `auto` parameter, so the URL no longer carries `auto=0&auto=1`.
- Dashboard shows request times and derived session labels in the proxy host's own locale and timezone instead of raw UTC, and the `today` window is now the host-local calendar day.

### Fixed

- Dashboard Auto-update checkbox could never stay on: the form submits a hidden `auto=0` followed by the checkbox's `auto=1`, and `GET /dashboard` read the first value, so a ticked box came back unticked with "refresh off". The last value now wins.
- Clicking the dashboard title now returns to `/dashboard` with all filters reset (relative link, so host and port follow whatever the router is configured to listen on).

- `.github/workflows/publish.yml` extracted the whole changelog from the first matched heading to EOF instead of one version's section. The dynamic awk regex `"^## \\[" v "\\]"` lost its backslash escaping of `[` and `]` in awk's string lexer, so the pattern actually evaluated was the bracket expression `^## [0.4.0-smoo.2]`, where `0-s` reads as an ASCII range matching almost any character - every `## [...]` heading matched the start rule, so the exit rule (which needs a non-matching heading to fire) never triggered. The extraction now matches the heading as a literal string via `index()` instead of a regex, with no backslash-escaping pitfall left to hit.
- Removed every reference to the private internal issue tracker from source comments, the changelog and `.github/dependabot.yml`, since this repository is public and those references resolved to nothing here.
- `restoreDelegation`'s anti-delegation patterns (`src/proxy/delegation.ts`) stopped matching: the vendor reworded both lines, and the fork's whole-line-**exact** match could never equal the current combined line, which now interpolates a tool name. Matching moved to a suffix-agnostic prefix (the short AgentTool line) and an anchored regex (the combined line, including its new `unless the user, a CLAUDE.md file, or a skill asks for it` exception clause - stripped along with the rest of the line, deliberately, since this flag exists so a pinned coordinator can delegate unconditionally; see the comment above `COMBINED_LINE`). The test fixture is replaced with the current wording (binary-derived from `claude.exe`, not yet captured live - see the new `--capture-system-prompt` flag below) and a test now asserts the old fixture no longer matches, so the two wording generations cannot be silently confused again.
- `master` was no longer a pure upstream mirror: two own commits (`5ebce7b`, adding the centrally managed `.github/dependabot.yml`, and `202b40e`, editing it) had been pushed there directly, which would have conflicted on the next upstream merge over a line upstream never ships. The branch was reset to upstream's tip, so it is byte-identical to upstream again. Nothing was lost: the baseline script writes that file through the contents API with no `branch` parameter, so it lands on the default branch `smoo/main`, and Dependabot reads the config only from the default branch - the `master` copy was read by nobody. `docs/BRANCHING.md` now states that centrally managed repository infrastructure belongs on `smoo/main` too, so the rule describes reality.

- The `restoreDelegation` test fixture is now wire-captured: a real Claude Code 2.1.296 request (`claude-opus-5`, one tool-bearing turn) through `claude-router start --capture-system-prompt` showed the combined line renders as `Do not use the Agent tool, workflows, or deep-research unless the user, a CLAUDE.md file, or a skill asks for it`, and `delegation.test.ts` now asserts the stripper removes exactly that line. Only the matched line is carried into the repository; the captured file was deleted. The `claude-opus-5-5` model id did not receive the line at all in the same experiment.

### Added

- Dashboard scope toggle: a `Scope` select in the filter bar plus `?scope=session|all` (default `session`, today's behaviour: events since the router started). `all` fills the request table from the last 2000 lines of `history.jsonl` via the new `readHistoryTail` (`src/proxy/history.ts`), which reads backwards in chunks and never parses the whole never-rotated file, so the table survives a router restart. The lifetime cards still come from `readLifetimeStats`, and the existing filters (including session, with events lacking a `sessionId` under "No session id") apply on top of either scope. Auto-refresh keeps the scope.
- The dashboard no longer shows a negative lifetime figure as one unexplained number. Negative `savedCents` is legitimate (the served model was priced above the requested one), so `Lifetime Saved` and `Session Saved` stay net and gain a sub-line splitting it into gross saved and a separate extra cost (`extra` on `RouteTotals`, `extraCostNote` in `src/proxy/dashboard.ts`), and `claude-router stats` gains an `Extra cost` row. Events without `requestedModel` (written before #4264, baseline unknown) are counted as their own slice inside the extra cost, neither excluded nor folded in. Unpriced events never count as extra cost.
- `DEFAULT_MODELS` (`src/models.ts`) is raised to the Claude 5.5 generation (`claude-haiku-5-5`, `claude-sonnet-5-5`, `claude-opus-5-5`; `fable` stays `claude-fable-5-1`, which is already current). `claude-router start` now validates the resolved `tiers` ids against the model list it already fetches for pricing (`staleTierIds`/`warnStaleTierIds` in `src/model-list.ts`) and warns once per tier, by name, when a configured id is not in that list - a hint the hand-written config (or an un-overridden default) points at a superseded generation. The check never fails the start and never changes routing or pricing (`familyForModel` resolves an unlisted id by family substring regardless), and it is skipped entirely when the pricing source fell back to the compiled-in table, since there is then nothing to validate the ids against. `doctor` gained the same check as a new warn-only probe (`staleTierIds` on `DoctorProbes`), reporting every stale tier id it finds or staying silent when the check was skipped.
- `routingMode: 'route' | 'observe' | 'off'` replaces the boolean `forceRoute` as the config's routing switch, with `--routing-mode` as its CLI flag. `route` is today's `forceRoute: true`, `observe` is today's `forceRoute: false` (passthrough, still recorded), and `off` is new: no routing and no recording. `forceRoute` stays as a backwards-compatible alias (`true` -> `route`, `false` -> `observe`) for `CLAUDE_CODE_PROFILE` and config.json files written before this field existed. The mode is surfaced in the startup banner, `claude-router status` (`Routing mode` row, replacing `Force-route`), `doctor` (a new warn-only probe), and the statusline (`GET /statusline` now reads `[<mode>:<tier> #<n>]` instead of `[auto:<tier> #<n>]` - a format change visible to anything else parsing that endpoint). Route events (`history.jsonl`, the dashboard) now carry `routingMode` so the three-mode comparison is distinguishable per event, not only by measurement window.
- `claude-router start` now prices models from `smoochy/openrouter-model-list`'s published `anthropic-models.json` instead of only the compiled-in table (`src/model-list.ts`). On every start it tries the remote list first, falls back to the last-good local cache (`~/.claude-router/model-list-cache.json`) on a network failure, and falls back further to the compiled-in `DEFAULT_PRICING` when there is no cache either - a user's own `pricing` config entry always wins over all three. The list is a bare array with no `schema_version` by design, so an incompatible future shape is caught by a shape check on each entry rather than a version gate. `doctor` gained a warn-only probe reporting the cache's age (or nothing, when no cache exists yet).
- `GET /dashboard` gained a `mode` filter (`?mode=all|route|observe|off|unknown`): a filter over the recorded history rather than separate measurement windows, so the three-mode comparison can re-slice an unrepresentative window instead of re-running it. The tier breakdown and the cost totals are recomputed for the selected slice (`filterByMode` in `src/proxy/dashboard.ts`), not read off the whole history. `off` is a real, selectable slice even though it records nothing by design and so always renders empty. Events written before `routingMode` existed get their own `unknown` slice rather than being folded into `all` silently or excluded outright - on a long-running install those pre-`routingMode` lines are most of the history, so hiding them from every mode but `all` would make the filter look broken rather than new.
- `restoreDelegation` gained a cross-restart drift alarm: a small persisted streak (`~/.claude-router/delegation-drift.json`) counts consecutive process starts, with `restoreDelegation` on, that saw a tool-bearing request and matched nothing (a single start proves nothing - a fresh install, or a start that only ever sees meta-calls, legitimately matches nothing once). Past 3 in a row (`STALE_PATTERN_STREAK`), the per-start report upgrades from the neutral "nothing removed" line to a loud "patterns are probably stale" warning, and `doctor` gained the same check as a new warn-only probe (`delegationPatternsStale`) so it is visible without waiting for a run of starts in the log. A one-shot opt-in diagnostic, `--capture-system-prompt` (off by default, never defaulted on by any scaffolded config), writes the next tool-bearing request's raw `system` field to a fixed, server-chosen path (`~/.claude-router/captured-system-prompt.json` - never a client-supplied name, per the path-traversal precedent in the session-title lookup) so a fresh fixture can be captured the next time the patterns drift; the file holds a full, unredacted system prompt and both the flag's help text and the file's own doc comment say so.
- `GET /dashboard` gained four more filters on top of `mode`: `role`, `model`, `tier`, `session` and `window` (`all|today|hour`), combined as one AND with `mode` and recomputed into the stat cards and tier breakdown exactly like the mode filter (`filterHistory` in `src/proxy/dashboard.ts`). `role` and `session` are optional on `RouteEvent`, so each has a `__none__` option for events missing the field - its own slice rather than silently excluded, the precedent set for pre-`routingMode` history. Filter option lists are built from the values actually present in `history`, never a hardcoded list. The `<meta http-equiv="refresh">` is now a user-controlled checkbox (default on, matching today's behavior); when on, it carries every active filter as a query parameter on the refresh target so the selection survives the next auto-refresh instead of resetting to "All". The session filter shows a readable name per session - the transcript's own `ai-title`/`custom-title` line when `~/.claude/projects/<project-dir>/<sessionId>.jsonl` resolves one (`src/proxy/session-names.ts`; this machine's transcripts carry no `summary` field, contrary to the ticket's premise - checked against ~4700 live files), falling back to a label derived purely from that session's own slice of the history (start time, duration, request count, most frequent role) for the roughly three-quarters of sessions with no resolvable title. The lookup is best-effort and never throws into the request path.

### Fixed

- The `vs All-Opus` dashboard card and the `vs all-opus` line of `claude-router stats` now name and price the effective `tiers.opus` from the config (the running proxy's resolved models for the dashboard, config plus provider defaults for `stats`) instead of the compiled-in `DEFAULT_MODELS.opus`, so they follow the 5.5 tier.
- Path traversal in the session-title lookup (HIGH): the `x-claude-code-session-id` request header was stored on `RouteEvent` with no validation, and `lookupSessionTitle` later built `join(root, dir, \`${sessionId}.jsonl\`)` from it with no containment check - a crafted header such as `../../../../some/file` could read a file outside `~/.claude/projects/<dir>/`, bounded only by the forced `.jsonl` suffix (CWE-22). The header is now validated against the real UUID shape at the point it is read (`src/proxy/handler.ts`, the trust boundary), via a new `isValidSessionId` export in `src/proxy/session-names.ts`; a rejected or missing id is simply dropped, same as no session id sent, so every downstream consumer (the dashboard, `lookupSessionTitle`) inherits the rejection for free. A rejected id does not drop the event - it still records and renders, falling back to the derived label, the precedent set for a missing field.

### Changed

- README's badge row and `.github` config no longer report upstream's build, package, funding or issue tracker as this fork's own. The CI badge now points at `smoochy/Claude-router`'s own `test.yml`; the npm version/downloads and node-version badges are gone (there is no `@sheruq/claude-router` package to read them from) and are replaced by a release badge (`img.shields.io/github/v/release/smoochy/Claude-router`, prereleases included, since the version scheme is a semver prerelease); the license badge now reads off the repository instead of the npm package. A one-line "Fork of" note naming upstream and linking `docs/BRANCHING.md` is added below the badges, since removing the badges must not remove the attribution. `.github/FUNDING.yml` (only upstream's monobank jar, nothing of this owner's) is deleted rather than left half-migrated, and `.github/ISSUE_TEMPLATE/config.yml`'s discussion and security-advisory links now point at `smoochy/Claude-router`. `.github/dependabot.yml` already named no upstream repository and is unchanged.

### Fixed

- `GET /dashboard` (`src/proxy/dashboard.ts`) no longer forces a horizontal scroll at a normal desktop width (`body`'s `max-width` raised from 1320px to 1680px to fit the eleven-column request table), the footer's request count now reads `filtered.length` clamped to `Math.min(50, filtered.length)` instead of `totals.requests` (which could disagree with the table since `foldOutcome` folds errors and passthrough rows differently), each tier bar now shows its absolute count next to its percentage, the mode dropdown's `select` and `option` elements now get explicit `background`/`color` from the existing CSS variables so the open popup is no longer low-contrast platform-default grey on white, and the stat cards are smaller so a normal set fits on one row instead of wrapping.

### Documentation

- `RELEASING.md` now documents the Mac install path (`npm install -g <release-asset-url>` then `claude-router install`) as a manual per-release step, and `docs/BRANCHING.md` now documents the upstream-sync cadence (manual, on demand, conflicts resolved by hand, the `-smoo.<n>` counter reset on a new upstream base).

## [0.4.0-smoo.2] — 2026-10-10

### Security

- Path traversal in the session-title lookup closed (HIGH): the `x-claude-code-session-id` request header was stored on `RouteEvent` with no validation and later built a file path from it with no containment check, so a crafted header could read a file outside the intended `~/.claude/projects/<dir>/` directory. The header is now validated against the real UUID shape at the point it is read, in `src/proxy/handler.ts`. A rejected or missing id is dropped, same as no session id sent; the event still records and renders.

### Added

- `requestedModel` recorded on `RouteEvent` and rendered as a derived Pin column on the dashboard (honored vs overridden), so a pilotfish pin can be told apart from a router override.
- `GET /dashboard` filters for role, model, tier, session and time window, AND-combined, with readable session names and a user-controlled auto-update toggle.

### Fixed

- Dashboard layout: wider table with no horizontal scroll, a readable mode dropdown, compact stat cards, absolute counts shown alongside the tier bar percentages, and the footer's request count now comes from the filtered history instead of `totals.requests`.

### Changed

- Dependency: `hono` bumped to 4.13.13, clearing GHSA-hxh3-vqpv-xpqv.
- README's badge row now shows this fork's own CI and release badges; the upstream npm and funding badges are gone.

### Documentation

- README gained a warning block, the fork's own `FUNDING.yml`, tip badges, and an upstream credit line.

## [0.4.0-smoo.1] — 2026-10-10

### Changed

- `smoo/main` is now this fork's work/release branch and default branch; `master` stays a pure upstream mirror. `publish.yml`'s "Tag must be on master" guard now checks `origin/smoo/main` instead. See `docs/BRANCHING.md` for the branch relationship and how upstream pulls reach `smoo/main`.
- **Every inherited workflow written for upstream's outside-contributor flow is gone.** `welcome.yml` (first-time-contributor greeting), `label.yml` plus its `.github/labeler.yml` config (PR area labelling), and `pages.yml` (published to `serhii-leniv.github.io`, a site this fork does not own) are deleted. `test.yml` stays, with its `push` trigger pointed at `smoo/main` instead of `master`. `pricing-check.yml` is unchanged; it already works for this fork.
- `package.json`'s `repository`, `homepage` and `bugs` now point at `smoochy/Claude-router` instead of `Serhii-Leniv/claude-router`, so issues filed from an installed fork build land in the right tracker.
- **`publish.yml` no longer publishes to npm.** This fork doesn't own `@sheruq/claude-router` on the registry, so `npm publish --provenance` and the OIDC-claims diagnostic step are gone. A `v*` tag on `smoo/main` still runs `npm test`, checks the tag against `package.json`, and `npm pack`s the tarball, then attaches that tarball to the GitHub release as a downloadable asset - install with `npm install -g <release-asset-url>`. `package.json` moves to `0.4.0-smoo.1`.

## [0.4.0] — 2026-09-04

### Changed
- **`claude-router install` needs no flags for Claude Code.** It now applies the Claude Code profile by default — force-route, session pinned to opus, delegation restored, orchestration plugin — writes the result to `config.json` so every later start behaves the same, and points Claude Code at the proxy through its own `settings.json` `env` block instead of your shell (no rc edit, no `setx`, no new terminal; just restart Claude Code). `--api-only` keeps the old plain-proxy behaviour for SDK apps; `--shell-env` additionally exports the variable in your shell. `doctor` accepts either route.
- **The plugin starts the proxy if it is not running.** On session start, if nothing answers on the proxy port, the hook launches `claude-router start -d` (which reads the config `install` wrote) and waits up to three seconds before reporting; after a reboot without autostart the session still ends up enforced. `CLAUDE_ROUTER_NO_AUTOSTART=1` disables it.

### Added
- **Claude Fable 5.1 and Mythos 5.1** (released 2026-09-01). The `fable` tier now resolves to `claude-fable-5-1`, which supersedes Fable 5 (still priced, now a legacy model). The `fable` substring meant 5.1 family-resolved at the right $10/$50 base the day it shipped — the fallback doing its job — but two things still needed rows: `claude-mythos-5-1` matches no family and would have priced at *zero*, and both 5.1 models bill **cache reads at 2.5% of input**, not the standard 10%.
- **Per-model cache-read rates** (`ModelPricing.cacheRead`, resolved via `cacheReadRate()`). `CACHE_READ_RATE` (10%) is now the default rather than a universal. On a cache-heavy client like Claude Code the cache-read line is most of the input bill, so applying 10% to Fable 5.1 overstated that component roughly 4x. The field is optional, so every existing pricing entry and every user `pricing` override keeps the standard rate — absent means standard, never free.

### Changed
- **The README says what is measured and what is assumed.** The "35%" headline is now labelled the replay upper bound it is, next to the one live session's 21%, with a table of every claim's status and its research note. The landing page no longer describes the 0–100 scorer removed in 0.2.2. `haikuMax`/`opusMin`/`hybridBand` are gone from both config examples.
- Thanks to @Nitjsefnie for four merged fixes in this cycle (#46, #48, #49, #64).
- **Savings can read negative again.** 0.3.2 clamped `savedCents` at zero (`countedSavings()`); that hid the turns routing lands *above* the baseline, which is exactly the signal [#61](https://github.com/Serhii-Leniv/claude-router/issues/61) fixed the baseline to expose. The clamp is gone; a sub-cent loss renders as a neutral `$0.00`, a real one as `extra`.
- **0.3.2 and 0.3.3 were published from a side branch** and are now merged into `master` (tagged `v0.3.2`/`v0.3.3` at their published commits), so every npm version is reproducible from git again.

### Added
- **Orchestration is measured, not promised.** `claude-router stats` and the dashboard now show a **dispatch rate** (coordinator turns that called the Agent tool, over turns that were offered it), **nested dispatch** (a subagent that delegated — roles are leaves), **cost by role** (`recon`, `builder`, `gate`, … plus `coordinator`), and a **vs all-opus** counterfactual (the session's tokens priced on the opus tier; an upper bound). Every subagent and coordinator row in `history.jsonl` carries `sessionId`, `coordinator`, `dispatchable`, `dispatched`, `nested` as applicable. All optional, so existing ledgers keep folding as before.
- **Orchestration plugin for Claude Code** (`plugin/`, installed by `claude-router install` through the `claude` CLI; `--no-policy` skips it; `claude-router policy install|status|uninstall` manages it alone). Five role agents — `claude-router:recon` (haiku), `builder` and `batch` (sonnet), `gate` and `audit` (opus, fresh-context review before and after risky work) — each opening with the marker the proxy pins on, plus a 2 KB session policy. Hooks are Node scripts, so the plugin works on Windows. On SessionStart it prints one line saying whether the proxy is actually enforcing (`claude-router: enforcing — session pinned to opus, subagent roles routed by the proxy`) or that tiers are advisory because the proxy is down or not routing. A SubagentStart hook reports each subagent's agent type to `POST /api/agents`, which is what lets the `agents` config mapping pin third-party agents by name. `/health` now reports `version`, `sessionModel` and `roleRouting`; `doctor` warns when the plugin is not installed.
- **Subagent role routing** (`src/roles.ts`, on by default under `--force-route`; `--role-routing off` to disable). A Claude Code subagent whose agent definition opens with `<!-- claude-router:role=recon -->` (or `builder`, `batch`, `gate`, `audit`) is pinned to that role's tier — haiku for reconnaissance, sonnet for implementation, opus for fresh-context review — and skips the classifier (and hybrid mode's Haiku call). Config `roles` overrides a role's tier (`{ "builder": "opus" }`); `agents` pins third-party agents by Claude Code agent type. Without a marker, a read-only agent the client already runs on haiku is confirmed at haiku instead of being floored to sonnet; shape never demotes. `x-router-role` names the deciding role; every subagent row in the ledger carries `subagent`, `role` and `roleSource`. Marker detection is a block-prefix test on the system prompt, never a search.
- **`x-router-reason`** — every routed response (streaming too) names the gate that decided the tier: `agentic:mid-loop`, `single-turn:short mechanical transform`, `session:coordinator-pinned`, `ai:level-2`. The same string lands in `history.jsonl` (`reason`), the verbose log, and a new dashboard column. It was computed on every request since 0.2.2 and reached none of them.
- The `fable` tier shows in the startup banner (marked opt-in) and has its own terminal colour.
- **Releases are published by CI, with provenance.** A `v*` tag on `master` whose version matches `package.json` runs the tests, publishes with `npm publish --provenance`, and creates the GitHub release from the CHANGELOG section. A tag on a side branch is refused — the failure mode that produced 0.3.2/0.3.3. `RELEASING.md` has the checklist.
- **The pricing table has a dated claim.** `PRICING_LAST_CHECKED` in `src/models.ts` records when the table was last verified; a weekly workflow opens one issue once it is older than 60 days, and `claude-router doctor` warns past 90. Not a failing test, so it cannot go red on an unrelated PR.
- **`claude-router help` is rendered from the options table.** `--session-model`, `--upstream` and `--restore-delegation` were live flags with no help line because the text was a second hand-written copy; a flag now cannot exist without one, and a test checks every flag appears.

### Fixed
- **Passthrough traffic shows up in the ledger.** Explicit-model `/v1/messages` requests forwarded without `--force-route` were never recorded, so the dashboard's passthrough bar was permanently zero and a user saw an empty ledger. They are now priced against the model the client named (saved = 0 by construction) on both the non-streaming and streaming paths; `count_tokens` and the non-`/v1` catch-all still never record.
- **Hop-by-hop headers are stripped on both passthrough paths** (`connection`, `transfer-encoding`, `accept-encoding`, `te`, …), through one shared forwarder instead of two hand-written copies.
- **`~/.claude-router` files are created owner-only** (`0600`; directory `0700`): the ledger, daemon state, log and config.
- **A 429 on opus no longer walks the request onto Fable.** `executeRoute`'s rate-limit walk-up ran to the end of `TIER_ORDER`, past `ESCALATION_CEILING`, so a library caller on the default `fallback: true` could be moved from a rate-limited opus route onto a $10/$50 model without asking. The walk-up now stops where escalation stops; an explicit fable pin still runs once.
- **`routing.haikuMax` / `opusMin` are now actually ignored.** The startup warning said they did nothing, but the AI classifier still mapped its 1–3 verdict through them, so removing "a no-op" from the config changed routing in `ai` and `hybrid` mode. The verdict maps to a tier directly (1→haiku, 2→sonnet, 3→opus) and carries a `reason` (`ai:level-N`, `ai:unparsed`), so AI decisions are as auditable as gate decisions.
- **`/health.requests` and the statusline `#N` count every request.** They read the length of the bounded in-memory history, so the number stopped at ~1000 and then oscillated as batches were trimmed. A monotonic per-process counter feeds both.
- **Stricter TypeScript** (`noUnusedLocals`, `noUnusedParameters`, `noImplicitOverride`, `noFallthroughCasesInSwitch`) instead of a linter — two dead helpers and a stray import fell out immediately. `npm run test:coverage` uses Node's built-in coverage; CI uploads the report as an artifact.
- **`getVersion()` says why when it cannot read `package.json`** instead of silently reporting `unknown` in the banner, `/health` and bug reports.
- **`routing.allowFable` is a typed option.** It only worked by accident of the proxy spreading untyped config; `RoutingTuning` and `ClassifyOptions` now declare it, so library callers can set it and the AI-outage fallback keeps it.
- **Requests outside `/v1` no longer 404** ([#63](https://github.com/Serhii-Leniv/claude-router/issues/63), thanks @smoochy). Passthrough was scoped to `/v1/*`, so every other path fell through to a local 404 instead of reaching the origin — including `HEAD /api/hello`, which Claude Code probes on startup, and `/api/organizations`. Passthrough is now a catch-all registered after the router's own endpoints, so `/health`, `/statusline`, `/api/last-route` and `/dashboard` still answer locally and everything else forwards verbatim, tagged `x-router-tier: passthrough`. Non-`anthropic` providers still return a clear 404 rather than forwarding.
- **Sonnet 5 is priced at its real $2/$10, so savings figures stop overstating what routing saved.** Sonnet 5's $2/$10 launched as introductory pricing through 2026-08-31, and we deliberately priced the announced $3/$15 successor so the numbers would not jump when it expired. It never expired: Anthropic made $2/$10 standard and cancelled the 2026-09-01 increase. The sonnet tier is the savings baseline, so every `savedCents`, every *Lifetime Saved* card and every `x-router-saved-cents` header was computed against a baseline 50% too expensive — and because a saving is a **difference**, the error amplifies rather than passing through: on a representative Claude Code turn (110K cached prefix, 800 in, 1200 out) a haiku route reported $0.0356 where the truth is $0.0178, exactly **2x**. Guessing the direction of a scheduled price change turns out to be the same bug as not tracking prices at all. Existing `history.jsonl` events keep the figures they were written with (they are folded, not recomputed); new events use the corrected rate, so a lifetime total will straddle both until you archive the ledger.
- **Sonnet 4, 4.5 and 4.6 keep $3/$15 instead of following the family rate down.** They were free-riding on the family fallback while it said $3/$15; Sonnet 5's price cut made the whole prior generation divergent in a single move, which would otherwise have understated every legacy-Sonnet call by a third. Same shape as legacy Opus, one generation down.
- **Savings are measured against the model the client asked for, not `defaultModel`.** The baseline was a fixed config constant (Sonnet), so opus-pinned Claude Code traffic was priced against Sonnet and the ledger reported a *loss* on runs that genuinely saved money — a measured sandbox session spent $3.34 against a $4.23 all-opus counterfactual, a 21% saving the dashboard rendered as −$0.80. The proxy now takes the baseline from the request's own `model` field, falling back to `defaultModel` when the client named nothing usable (absent, `"auto"`, or unpriced). A routed-down request books the real saving; a request served on the model it asked for books exactly `$0.00`; routing *up* still books an honest negative. Existing `history.jsonl` records keep their original figures — lifetime totals reflect the new baseline only for events recorded from here on.

## [0.3.3] — 2026-07-26

### Fixed
- **`--restore-delegation` reported "not present" while it was working.** The one-per-process report fired on whichever request came first, and against live Claude Code 2.1.220 that is a tool-less meta-call with a ~1.3K system prompt which legitimately carries no payload — the real coordinator turn (31 tools, ~10.3K prompt, both lines present) arrives second. So the first and only line an operator saw was `the known injected lines were not present`, while the strip was in fact removing both lines from every coordinator turn. The no-match report is now gated on the request carrying tools, the same structural agentic/meta split the session pin already makes; a match is still reported the moment it happens. Verified on real traffic through the proxy, before and after. Behaviour of the strip itself is unchanged — only what gets printed.

## [0.3.2] — 2026-07-26

### Added
- **The `opus` tier resolves to Opus 5** (`claude-opus-5`), which ships at the same $5/$25 as Opus 4.8, so the promotion moves no cost figure. `normalizeParamsForTier` drops `thinking:{type:'disabled'}` when `output_config.effort` is `xhigh`/`max`, a pair Opus 5 rejects.
- **`--restore-delegation` — put subagents back within reach** ([#55](https://github.com/Serhii-Leniv/claude-router/issues/55), thanks @smoochy). Claude Code 2.1.219+ injects a system-prompt section telling the model not to spawn subagents unless explicitly asked. Verified against the shipped 2.1.220 binary, it is gated on a **model capability** rather than user config — `opus_5_prompt_bundle`, which of every `capabilities:[…]` array in that binary exactly one model carries: `claude-opus-5` — with a killswitch that defaults off and no settings key, CLI flag or env var to override it ([anthropics/claude-code#80988](https://github.com/anthropics/claude-code/issues/80988)). That silently breaks `sessionModel`: the pin exists so *subagents* carry the volume on cheaper tiers, and with delegation suppressed the pinned tier does every turn itself, costing more than not pinning. The new flag removes those lines from the system prompt on routed requests. **Off by default** — this is the one place the proxy edits a prompt — and never silent: the banner shows it, and one log line per process reports whether the payload was actually found, so a vendor rewrite surfaces instead of looking like success. The match is whole-line and exact, inside `system` only: a substring or regex rule would strip text out of a user's own documentation that merely quotes the line, which is the failure mode `latestUserText` already documents. Removal is deterministic, so the edited prefix pays one cache write and is warm from the second request on.

### Changed
- **Savings are counted, never subtracted** (`countedSavings()`). `baseline − actual` goes negative whenever routing lands *above* the baseline, and reporting that signed delta made the ledger read as if the router had spent the user's money — one opus call cancelled out dozens of haiku wins and the dashboard's "saved" card went red. A route at or above the baseline now contributes **0**. The clamp is per event, never on a total, and lives at both seams (`computeRouteCost` and `foldOutcome`) so a `history.jsonl` written before the rule folds to the same lifetime figure as a fresh one. Consequence to know: over-routing no longer shows up as negative savings — read the tier distribution and the cost card for that.

### Fixed
- **`sessionModel` no longer pins Claude Code's meta-calls to the top tier.** The pin read "no `x-claude-code-agent-id` header" as "coordinator", but Claude Code's session-title and summary calls arrive without that header too — so `--session-model opus` sent them to Opus, paying the top tier to name a session (these were 29% of requests on the wire corpus). The pin now also requires the request to carry tools, which every real coordinator turn does and the meta-calls never do. Measured against live Claude Code v2.1.220: the title call was `opus (pinned)` before and `sonnet` after, with the coordinator still pinned and subagents still routed by evidence.

## [0.3.1] — 2026-07-25

### Added
- **`sessionModel` — pin the Claude Code coordinator session to a tier** ([#55](https://github.com/Serhii-Leniv/claude-router/issues/55), thanks @smoochy). Set `--session-model opus` (or `"sessionModel": "opus"` in `config.json`) to keep Claude Code's main interactive session on one tier — a large context window with no early compaction — while tasks and subagents still route down by evidence. Coordinator vs subagent is told apart by the gateway protocol's `x-claude-code-agent-id` header, which Claude Code sets only on subagent requests, so it works even when subagents inherit the main model. Only effective under `--force-route` (the startup banner flags when it isn't); a config typo naming an unknown tier degrades to normal routing rather than sending the API `model: undefined`. Verified against live Claude Code v2.1.219.

### Fixed
- Docs no longer imply `defaultModel` is a `config.json` option — it is a library-only field and only sets the savings baseline, never the routed model. Use `sessionModel` to influence routing ([#55](https://github.com/Serhii-Leniv/claude-router/issues/55)).

## [0.3.0] — 2026-07-23

Production-hardening release from a full three-angle audit (core library, proxy/CLI, packaging).

> ⚠️ **Breaking:** `router.stream()` is now async. The old form returned a Proxy that broke `for await` and `.on()` chaining and could crash the host process with an unhandled rejection — no working code can depend on it. Migration is one `await`:
> ```ts
> const { stream, meta } = await router.stream({ ... });
> for await (const event of stream) { /* real SDK MessageStream */ }
> ```

### Changed
- **`stream()` returns `Promise<StreamResult>` (breaking).** Classification is awaited first, then the caller gets the untouched SDK `MessageStream` — `for await`, `.on()` chaining, and `.finalMessage()` all work as in the plain SDK. `meta` still resolves after the stream completes; it is pre-marked handled, so a caller that ignores it can no longer crash the process via `unhandledRejection` when a stream errors. Also drops the deep import of `@anthropic-ai/sdk/lib/MessageStream.js` (internal SDK layout) for a type derived from the client surface.

### Security
- **Removed wildcard CORS (breaking for cross-origin browser reads).** The proxy served `Access-Control-Allow-Origin: *` on every route, letting any webpage in the operator's browser POST `/v1/messages` to localhost and read the response — with `bedrock`/`vertex` that spends the operator's cloud credentials with no authentication. No supported consumer needs CORS (the dashboard is same-origin; CLI/statusline use Node fetch). A test pins the header's absence.
- The non-loopback bind warning now also fires for the `anthropic` provider — an exposed proxy is an open, unauthenticated relay regardless of provider.

### Fixed
- **Streaming failures get honest status codes.** Pre-stream errors (401 auth, 400 validation, connection failures) previously surfaced as `200 OK` carrying an SSE `event: error` frame; the first stream event is now awaited before headers are committed, so they map to their real HTTP status like the non-streaming path. Connection errors map to 502 instead of silently becoming 200 (the SDK's `APIConnectionError` has no `status`).
- **Mid-stream failures no longer vanish from the books.** A stream that dies after headers are sent still emits the SSE error frame, and is now recorded with an `error` field; `stats` shows an `Errors` row and the money totals exclude the placeholder zeros. Legacy history lines are unaffected.
- **`executeRoute` defensive gaps.** An unknown tier now throws a typed error instead of sending the API `model: undefined`; a failed escalation retry (e.g. the escalated tier is rate-limited) serves the truncated-but-real original response instead of discarding it and re-walking the tiers; the exhausted-loop path can no longer `throw undefined`.
- **Port conflicts fail cleanly.** `EADDRINUSE`/`EACCES` on startup print an actionable message and exit 1 instead of an uncaught stack trace.
- **`restart` with no daemon state warns** that the previous flags (e.g. `--force-route`) are not carried over, instead of silently restarting with defaults.
- `claude-router stats` no longer renders a signed zero like `-$0.00` or `extra $0.00` for sub-cent savings; they now show a neutral `$0.00` ([#38](https://github.com/Serhii-Leniv/claude-router/issues/38))
- **`files` no longer sweeps all of `assets/` into the published package.** The entry was the bare directory, so `npm pack` picked up anything sitting there — including files not tracked in git, which meant the tarball could differ between machines. A 147kB promo image was caught on its way into 0.2.2 this way. Narrowed to `assets/claude-router.svg`, the only asset the README actually references.

### Added
- **`RouterConfig.logger`** — inject a warn sink (or `{ warn: () => {} }` to silence) for the library's warnings (unpriced models, dead config keys); embedders no longer get unconditional `console.warn` from library code. Default behavior unchanged.
- **`proxy.log` rotation** — rolls over to `proxy.log.1` at 5 MiB on daemon start ([#49](https://github.com/Serhii-Leniv/claude-router/pull/49), thanks @Nitjsefnie); `logs` reads a bounded tail (256 KB) instead of the whole file into memory, and `logs -f` survives rotation instead of silently going quiet. `history.jsonl` is deliberately never rotated (it is the lifetime-savings ledger; archive it anytime — stats restart from zero, with a one-time nudge past 100 MB).
- **Graceful shutdown** — SIGINT/SIGTERM close the server with a capped drain (POSIX + Ctrl+C everywhere; Windows `TerminateProcess` remains abrupt by design, with nothing to flush).
- **Dashboard restyle** — new dark theme with live tier bars and card layout, building on the sign-correct savings cards: the lifetime card no longer renders a negative total as hardcoded green `$-0.00` ([#46](https://github.com/Serhii-Leniv/claude-router/pull/46)) and the Session Saved card keeps its 4-decimal precision with the same sign/tone rules ([#48](https://github.com/Serhii-Leniv/claude-router/pull/48), both thanks @Nitjsefnie).
- Dedicated tests for `executeRoute`, the CLI server-bind path, log rotation/tail reads, and the streaming failure modes (driven over real sockets).

### Known limitations (deferred, low severity)
- Passthrough forwards client headers verbatim (no allowlist); `~/.claude-router` files are not chmod-0600; a recycled PID on Windows could make `stop` signal an unrelated process; the dashboard "session" figures cap at the last 1000 events; `computeRouteCost`/`TIER_ORDER` and friends are not re-exported from the package entry; no ESLint/Prettier in the repo (typecheck only).

## [0.2.2] — 2026-07-21

> ⚠️ **Contains breaking changes despite being a patch release.** A `^0.2.1` range picks this up automatically. If you `import` the scoring helpers (`heuristicScore`, `heuristicScoreDetailed`, `scoreToTier`, `scoreToConfidence`, `HEURISTIC_WEIGHTS`), **your build will fail** — they no longer exist. Use `routeByEvidence` instead. If you only run the proxy or use `createRouter()`, nothing you call has changed, but routing decisions will differ: Sonnet is now the default and tier selection no longer runs on a keyword score. Pin `0.2.1` if you need the old behaviour while you migrate.

### Changed
- **Routing is evidence-based gates, not a keyword score (breaking).** The additive 0–100 scorer let unrelated weak signals sum into an expensive decision — `matrix` (+25) and `determinant` (+25) reached the Opus threshold on a beginner numpy question, with neither word being evidence of difficulty. Summing was the bug, so no weight tuning could fix it. Replaced by `routeByEvidence()`: **Sonnet is the default** and leaving it requires positive evidence; gates are **conjunctive**, so coincidental matches cannot combine; and the agentic and single-turn profiles are scored separately because they expose different signals. Agentic routing keys on **loop position** — is the last message a `tool_result` — which is the one routing signal with a measurement behind it. Every decision carries a `reason` (e.g. `agentic:mid-loop`), so routing is auditable rather than a number you have to trust. See [`research/`](research/).
- **Hybrid mode's score band is gone.** It now asks Haiku exactly when no gate fired and routing fell through to the default, instead of when a score landed between two thresholds.

### Added
- **Fable 5 as a fourth tier** ($10/$50), with per-tier pricing and parameter normalization — Fable rejects `thinking: {type: 'disabled'}`, so a client that disables thinking would 400 the moment it routed there. Reaching fable is **opt-in** (`routing.allowFable`) and requires depth *and* long-horizon signals together; the retry path never reaches it at all. Nothing measured supports predicting "super hard" from request text, and at 2x Opus a wrong promotion is the most expensive mistake the router can make.
- **Structural refusal detection** — `stop_reason: 'refusal'` (Opus 4.7+, Sonnet 5, Fable 5) is checked before the lexical phrase list. It is language-independent, so it covers every language without a single new pattern; measured coverage is 100% of responses against the lexical path's 0.4%. `REFUSAL_PATTERNS` stays as the fallback for older models and for soft refusals, which arrive as `end_turn`. Includes the German patterns from the earlier step toward #3. Closes #22.
- **`research/`** — the measurements behind the routing design: a literature review (23 sources, 14 confirmed / 11 refuted claims), a detector measurement over 35,314 real responses, a tier head-to-head, and a documented failed experiment. Scripts are reproducible and make no network calls.

### Fixed
- **`shouldRetry` could escalate away from Opus.** It gated "nowhere to escalate" on the end of `TIER_ORDER`, so appending fable silently made Opus retryable. Both it and `nextTier` now gate on `ESCALATION_CEILING`.

### Removed
- **The additive scorer's public surface (breaking).** `heuristicScore`, `heuristicScoreDetailed`, `scoreToTier`, `scoreToConfidence` and `HEURISTIC_WEIGHTS` are no longer exported — there is no score to expose. `routeByEvidence`, `isAgentic` and `isMidLoop` are exported instead. `routing.haikuMax` / `opusMin` / `hybridBand` are still accepted but are **no-ops**, kept so an existing config file loads rather than failing on upgrade.

### Known limitations
- **Fable on Bedrock / Vertex is not wired up.** Its inference-profile ID on those platforms is unverified, so the `fable` tier resolves to **Opus** there rather than risking a 404 — a request routed to fable on Bedrock or Vertex silently runs on Opus. This is inert while `allowFable` is off (the default). Set `tiers.fable` yourself, and verify it against your console, if you enable fable there.
- **The single-turn haiku gate is unmeasured.** Its conditions are a deliberate conservative choice, not a calibrated result — the experiment that would have calibrated them failed, and is documented rather than quietly dropped.

## [0.2.1] — 2026-07-13

### Fixed
- **Claude Code no longer over-routes to Opus (negative savings)** — with `--force-route`, the classifier scored Claude Code's constant harness (huge system prompt + ~15 tool definitions), not the user's task, pushing every request — even `"what is 2+2?"` — over the Opus threshold and costing *more* than the Sonnet baseline. The classifier now scores the **latest user turn** and caps the combined harness contribution, so routing follows the task. The `anthropic-beta` header is also forwarded on the **passthrough** path (routed calls already kept it).
- **count_tokens and other `/v1` endpoints no longer 404** — the proxy only served `POST /v1/messages`, so Claude Code and the VS Code extension 404'd on `/v1/messages/count_tokens` (and model listing). Non-routable `/v1/*` requests now forward verbatim to Anthropic (auth + `anthropic-beta` headers preserved), tagged `x-router-tier: passthrough`. Non-`anthropic` providers return a clear 404 for these.
- **`ANTHROPIC_BASE_URL` now reaches GUI-launched apps on macOS** — `install` also runs `launchctl setenv` (and `uninstall` runs `launchctl unsetenv`), so VS Code / the Claude Code extension started from Dock/Finder inherit the proxy URL without being relaunched from a terminal. The shell-rc export alone never reached them.
- **Proxy no longer 500s on an unexpected response shape** — `shouldRetry` read `response.content.filter(...)`; when the upstream response omitted `content`, the resulting `TypeError` was uncaught in the non-streaming handler and surfaced as a 500 (leaking the connection). Retry inspection now guards missing `content`/`usage` and skips retry instead of throwing.
- **`install` no longer fights the autostart supervisor for the port** — it started a detached daemon *and* registered a KeepAlive LaunchAgent (macOS) / `--now` systemd unit (Linux), so both bound port 4000 and the supervisor's instance looped forever on `EADDRINUSE`, flooding the log. Autostart is now registered first; the daemon is only started if the supervisor didn't already bring the proxy up, and the supervised PID is recorded so `status`/`stop`/`restart` keep working. Windows (login-only Run key) still starts a daemon at install time.
- **Routed non-streaming requests with large `max_tokens` no longer 500** — the SDK refuses a non-streaming `messages.create` whose implied duration exceeds 10 minutes unless an explicit timeout is set, throwing a base `AnthropicError` (no status). Claude Code sends large `max_tokens` on non-streaming requests, so this threw uncaught in `handleNonStreaming` (whose catch only handled `APIError`) and surfaced as a 500 with a leaked connection. The router now passes an explicit timeout to non-streaming creates, and the handler returns a structured error for any non-API `AnthropicError` instead of throwing.
- **Proxy no longer 500s on an unexpected response shape** — the non-streaming handler assumed a well-formed `Anthropic.Message`: `shouldRetry` read `response.content.filter(...)` and `computeCosts` read `response.usage.cache_read_input_tokens`. A response missing `content` or `usage` threw an uncaught `TypeError` (the handler's catch only handles `APIError`), surfacing as a 500 and leaking the connection — which could wedge the proxy. Retry inspection now guards missing `content`/`usage`, and cost math guards a missing/partial `usage`, so the request path can't crash on a malformed response.
- **Proxy no longer calls itself in an infinite loop** — the proxy builds its Anthropic SDK clients from the request credentials, and the SDK inherits `ANTHROPIC_BASE_URL` from the environment. Once that variable points at the proxy (the whole point of the install step, and required for GUI apps via `launchctl setenv`), every upstream call — routed requests *and* the hybrid classifier's Haiku call — went back to the proxy, which forwarded it to itself, endlessly (observed: tens of thousands of zero-token events, port saturation, client hangs). The proxy now pins `baseURL` to `https://api.anthropic.com` when constructing its clients, so it always reaches the real API regardless of the ambient `ANTHROPIC_BASE_URL`.
- **Routed requests keep the client's `anthropic-beta` header** — the routed path rebuilds the request through the SDK, which dropped the incoming `anthropic-beta` header. Bodies that depend on a beta feature (e.g. Claude Code's `context_management`) then 400 with `"Extra inputs are not permitted"`, because the field is present but its enabling beta flag is gone. The header is now relayed to both the non-streaming and streaming `messages.create`/`stream` calls (including escalated retries).

## [0.2.0] — 2026-07-02

### Added
- **Persistent savings history** — every routed request is appended to `~/.claude-router/history.jsonl`; new `claude-router stats [--json]` command shows lifetime savings with a per-day breakdown, and the dashboard gains *Lifetime Saved* / *Lifetime Requests* cards.
- **GitHub Actions CI** — full build + test suite on Ubuntu/Windows/macOS × Node 18/22.
- GitHub Pages landing site (`docs/`).

### Fixed
- **Cost accuracy with prompt caching** — cache reads now bill at 10% and cache writes at 125% of the input rate. Costs and savings were previously understated for clients that cache heavily (Claude Code does). Cache token counts surface in `RouteMeta`/route events.

## [0.1.0] — 2026-07-02

### Added
- **Cross-platform install** — `install`/`uninstall` now work on Windows (HKCU Run key + `setx`), macOS (LaunchAgent), and Linux (systemd user unit) on top of a detached background daemon with health-verified startup.
- New CLI commands: `start -d` (daemon), `restart`, `logs [-f]`, `init`, `doctor`, `--version`; unknown commands error with a suggestion instead of silently starting a server.
- Colored terminal output (zero dependencies), aligned status/start boxes, honest per-step ✓/✗ reporting.
- Classifier signals for tool use, tool results, and images; `routing` config block (`haikuMax`, `opusMin`, `hybridBand`, `aiTimeoutMs`, `classifyCacheSize`); hybrid mode AI-confirms signal-poor (e.g. non-English) prompts.
- AI classification cache (LRU) and per-credential SDK client cache in the proxy.

### Changed
- **Proxy binds to `127.0.0.1` by default** (new `--host` flag to override, with a warning for bedrock/vertex). Previously listened on all interfaces.
- AI classifier no longer throws: 1.5s timeout and any error fall back to the heuristic.
- `CostTracker` keeps running aggregates instead of an unbounded per-call array.
- Statusline uses a `node` one-liner instead of requiring `curl` + `python3`.
- Bare-flag invocation (`claude-router --port ...`) is deprecated in favor of `claude-router start`; it still works with a warning.

### Fixed
- Heuristic scoring: unreachable `>2000 token` branch; substring keyword false-positives ("listen" matched "list").
- `status` hardcoded port 4000; invalid `--classifier` was silently ignored; `uninstall` only cleaned the literal port-4000 zshrc line; install printed success even when `launchctl load` failed.
- Passthrough no longer re-serializes bodies or buffers non-streaming responses, and strips stale `content-encoding`/`content-length` headers.
- `npm run build`/`npm test` work in Windows shells.

## [0.0.5] and earlier

Initial releases: routing proxy with heuristic/AI/hybrid classification, auto-retry and rate-limit fallback, cost tracking and dashboard, macOS install, multi-provider support (Anthropic/Bedrock/Vertex), config file, and the `claude-router` CLI.
