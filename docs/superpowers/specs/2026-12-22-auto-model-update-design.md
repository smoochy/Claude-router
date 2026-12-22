# Automatic model updates - design

Status: draft, awaiting approval. Covers `smoochy/Claude-router` (branch base `smoo/main`), `smoochy/openrouter-model-list` (branch base `main`) and the private infrastructure repository that publishes the list.

## Intent

When Anthropic ships a newer Haiku, Sonnet, Opus or Fable, claude-router should route to it without anyone editing `config.json` or restarting the proxy. This is on by default and can be switched off, for everything or per tier.

Trigger: on 2026-12-22 the proxy kept routing to `claude-sonnet-5-5` after the 5.6 generation shipped, until the config was edited by hand and the proxy restarted.

## Goals

- A running proxy picks up a newer model of a tier's family without a restart.
- On by default, for existing installs too: an absent key means on.
- Opt-out globally or per tier. An opted-out tier uses exactly the configured id.
- A tier is never moved to an older version than the configured one.

## Non-goals

- Bedrock and Vertex. Their ids and per-account access differ, so auto-update applies to provider `anthropic` only.
- The library entry point (`src/index.ts`). Proxy only.
- Rewriting the user's `config.json` at runtime.
- Rewriting passthrough requests (including `passthroughHaiku`, `observe` and `off`). Auto-update affects routed requests only.
- Hot-reloading other `config.json` settings.

## How it works today

- `cmdStart` (`src/proxy/cli.ts`) calls `loadModelListPricing()` once. It reads `anthropic-models.json` from `openrouter-model-list` `main`, then the local cache, then the built-in snapshot.
- `applyStaleTierReplacements()` swaps a configured id only when it is listed in `FORMER_DEFAULT_MODELS`. Current defaults and all other ids stay as they are.
- `install` and `init` write explicit `tiers` into `config.json`, so practically every install has fixed ids.
- The list is generated once a day and lands through a pull request. The required check `cross-repo-references` waits for approval on pull requests opened by `GITHUB_TOKEN`, so the workflow's own immediate merge is refused and the pull request waits for the fleet automerge. The last twelve took between about 5 hours and 4 days to merge. A higher generation frequency alone would therefore not deliver models faster.

## Approaches

Source of the model list:

1. **Existing published list, refreshed hourly (picked by the user).** Smallest router change, needs no credentials in the proxy, carries prices.
2. Query `/v1/models` from the proxy. Fastest, but needs credentials the proxy only sees per request, and prices would still come from the list.

Getting the hourly list past the merge delay:

1. **Push to `main` from a private workflow (picked by the user).** The automation App already bypasses the ruleset and its key already lives in the private infrastructure repository, so no key returns to a public repository and no policy changes.
2. Publish to a separate unprotected branch with `GITHUB_TOKEN`. No secret, but a second URL.
3. Put the App key back into the public repository. Rejected: it was removed on purpose.

Configured ids:

1. **Automatic wins, with opt-out per tier (picked by the user).**
2. Automatic wins, global opt-out only. Less code, but no way to hold a single tier.
3. Configured ids stay fixed. No effect on existing installs, because `install` writes the ids.

## Design: publishing

- A workflow in the private infrastructure repository runs `scripts/generate_anthropic_models.py` from `openrouter-model-list` and, if the output changed, pushes `anthropic-models.json` and `history/anthropic-models.jsonl` to `main` with an App token.
- It is triggered hourly by a small git-managed cron stack on the operator's server through `workflow_dispatch`. A GitHub `schedule` stays as a fallback only, because GitHub starts such runs hours late.
- The daily `update-anthropic-models.yml` workflow in `openrouter-model-list` is removed. The other model lists are unchanged.
- A pricing or fetch error fails the run and leaves the last published list in place, as today.
- The published URL does not change. README of `openrouter-model-list` documents the new cadence and publisher.

## Design: claude-router

### Config

```jsonc
"autoUpdateModels": true                  // default, also when the key is absent
"autoUpdateModels": false                 // off for all tiers
"autoUpdateModels": { "opus": false }     // off for opus, on for the rest
```

- `install` and `init` write `true` when the key is missing and keep an existing value, including under `init --force`. The key is carried through `parseServeArgs` and `OBJECT_KEYS`.
- Config file only, no CLI flag.
- An invalid value (for example the string `"false"`) prints a warning and counts as off for the scope it covers, because whoever wrote the key most likely wanted to opt out.
- `doctor` accepts the key and reports unknown tier names below it.

### Choosing the model

- The floor of a tier is the configured id, else the built-in default.
- Candidates are list entries whose id has the exact form `claude-<tier>-<major>[-<minor>][-<yyyymmdd>]` (minor is at most two digits, so a date is never read as a minor) and whose `lifecycle` is `active` or absent. Variants with other suffixes are never picked.
- The candidate with the highest version wins, compared by major and minor from the id, not by `created_at`. It replaces the floor only if its version is strictly higher. If a dated and an undated id share a version, the undated one wins.
- A floor id that does not match the form (custom or gateway id) is a deliberate choice and is left alone.

### When

- At start the proxy chooses from the remote list, else from the local cache. The built-in snapshot supplies prices only, never the choice, because it drops `lifecycle`.
- The running proxy refreshes every hour. A refresh is applied only if the remote fetch succeeded. The timer does not keep the process alive.
- Each choice is calculated from the floor again, so withdrawing a model from the list also takes effect.
- A refresh keeps the same config object and reassigns `models`, `pricing` and `defaultModel`. Each request snapshots all three once, so a request in flight cannot mix generations. User `pricing` entries keep priority.
- An empty list counts as a failed fetch and does not overwrite the cache.
- Selection needs the raw list entries with `lifecycle`, not only the derived price table.
- Every change logs one line: tier, old id, new id.
- `MODEL_LIST_URL` is unchanged. Cache and snapshot fallback stay.
- The routing classifier always calls the haiku floor id, because classifier errors are swallowed and an unusable new Haiku would silently disable AI classification.

### If an automatic model is rejected

This applies only when the sent id was chosen automatically, to streaming (before the first event) and non-streaming requests. The error is identified by its numeric `status`. The retry is per API call, inside `executeRoute`: an optional floor map is used by both `create` sites (first call and escalation), and the library does not pass it. A first call that succeeded is never repeated. The recorded route carries the model that actually answered and its price.

- On 400, 403 or 404 the proxy retries the request once with the floor id and logs a warning. 429, 529 and other statuses reach the client as today.
- If the floor request also fails, the original error is returned and nothing else changes.
- If the floor succeeds after a 403 or 404, the id is kept in an in-memory reject list and the tier stays on the floor id. The next successful hourly refresh clears the list, so the model is picked up again once it is usable. A failed refresh keeps the list.
- After a 400 the id is not rejected: a single unusual request must not switch the tier off for everyone. If a new generation rejects a parameter in general, affected requests keep working through the retry, at the price of one extra call each.

### Showing the active model

- `/health` gets a new tier-models field, read from the live config on every call, not from the copy `server.ts` makes at startup.
- `doctor` shows them per tier with automatic or pinned. Without a running proxy it shows the calculation from the cache and says so.
- `stats` uses both the selection and the price table from the cached list, with user `pricing` on top.
- The dashboard's opus comparison uses the active price table instead of the built-in one.

### Replaced code

The former-default mechanism (`FORMER_DEFAULT_MODELS`, `staleTierIds`, `applyStaleTierReplacements`, `rewriteStaleTiers` and the related `doctor` check) is removed. Auto-update covers its purpose, and with an opt-out it would override an id the user pinned. `install` no longer rewrites old ids in `config.json`. Consequence: Vertex configs with an old default id stay on that model. Bedrock is unaffected, because its ids never matched the former defaults.

### Known costs

- The first request after a switch rebuilds the prompt cache for running sessions.
- A new model in the same family may have a different price. The list carries it, and the savings figures follow.
- The list generator fails as a whole when any model has no price, so a new model that needs a price alias delays the published list until it is added. Accepted by the user.

## Verification

- Unit tests: version comparison (including dated ids, `4-20250514`, and a configured id newer than the list), deprecated and suffixed ids, all config forms, invalid values, provider restriction, failed refresh, start with a failed fetch (uses the cache), withdrawn model, floor retry for both request types and for the escalation call, a rejected id staying rejected until the next successful refresh (and across a failed one), and a request failing on both ids rejecting nothing.
- Full test suite, build and typecheck.
- Live: let the trigger dispatch the workflow and read the published URL. Then run a proxy on a spare port against a stub upstream and a local list, change the list, and confirm that the routed model changes without a restart. Once against the real API: history produced by a newer model is accepted when replayed to the floor model.
- README, CHANGELOG and the `doctor` documentation are updated in the same pull requests.

## Order

1. Publishing: workflow and trigger live, daily Anthropic workflow removed, a triggered run verified.
2. `claude-router`: implementation, pull request into `smoo/main`, release.

## Left to the builder

File layout, function names, the exact cron minute, and how the refresh interval is injected for tests.
