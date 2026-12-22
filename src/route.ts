import Anthropic from '@anthropic-ai/sdk';
import { ESCALATION_CEILING, TIER_ORDER } from './models.js';
import { shouldRetry, nextTier } from './retry.js';
import { normalizeParamsForTier } from './params.js';
import type { Tier } from './types.js';

/**
 * The routing execution kernel, shared by all four routed paths: the library's
 * `ClaudeRouter.send`/`stream` and the proxy's `handleNonStreaming`/
 * `handleStreaming`. Given a chosen tier it validates the tier, resolves its
 * model and normalizes the request for that model — and, for the non-streaming
 * entry, calls the API, optionally walks up on rate limits, and escalates once
 * if the response is truncated or a refusal.
 *
 * Keeping this in one module is what makes routing semantics consistent across
 * the callers — before, each re-implemented the loop and they had already
 * drifted on the escalation condition.
 *
 * Retry is deliberately non-streaming only: there is no retry once bytes have
 * flowed. That is why {@link startRouteStream} stops after opening the stream
 * rather than sharing `executeRoute`'s loop. What it does share is everything
 * *before* the call — which the two streaming callers used to re-implement, with
 * `stream()` growing a second unknown-tier `TypeError` that read its expected
 * tiers from a different source than this one.
 */

/** The SDK's streaming handle, derived from the client surface rather than a
 * deep `lib/` import — internal SDK layout is not a stable export. */
export type MessageStream = ReturnType<Anthropic['messages']['stream']>;

/**
 * A tier outside TIER_ORDER would otherwise reach the API as `model: undefined`
 * — fail loudly at the seam instead.
 */
function unknownTierError(tier: string): TypeError {
  return new TypeError(
    `[claude-router] Unknown tier "${tier}" — expected one of: ${TIER_ORDER.join(', ')}`,
  );
}

export interface RouteResult {
  response: Anthropic.Message;
  tier: Tier;
  model: string;
  /** True if the served tier differs from the classified one (rate-limit walk-up or escalation). */
  fallbackUsed: boolean;
  retried: boolean;
  retryReason: 'truncation' | 'refusal' | null;
}

export interface ExecuteRouteOptions {
  /** Walk up `TIER_ORDER` on a `RateLimitError` instead of throwing. */
  fallbackOnRateLimit: boolean;
  /** Per-request SDK options forwarded to every create call (e.g. the anthropic-beta header). */
  requestOptions?: { headers: Record<string, string> };
  /** Retry an automatically chosen model on its floor id when the API rejects it. The library does not pass it. */
  floor?: FloorRetry;
}

export interface FloorRetry {
  /** Configured (or default) id per tier. A sent id that differs from it was chosen automatically. */
  models: Record<Tier, string>;
  /** Called after a 403/404 once the floor id has answered, so the id is skipped from now on. */
  onReject?: (model: string) => void;
}

/**
 * Run one API call, repeating it once on the floor id when an automatic model is
 * rejected (400/403/404). If the floor fails too, the original error is thrown.
 */
export async function withFloor<T>(
  tier: Tier,
  model: string,
  floor: FloorRetry | undefined,
  call: (model: string) => Promise<T>,
): Promise<{ value: T; model: string }> {
  try {
    return { value: await call(model), model };
  } catch (err) {
    // Numeric status, not instanceof: provider SDKs ship their own error classes.
    const status = (err as { status?: unknown } | null)?.status;
    const floorModel = floor?.models[tier];
    if (!floorModel || floorModel === model || (status !== 400 && status !== 403 && status !== 404)) throw err;
    console.warn(`[claude-router] ${model} rejected with ${status}; retrying ${tier} with ${floorModel}`);
    let value: T;
    try {
      value = await call(floorModel);
    } catch {
      throw err;
    }
    // A 400 can be one unusual request, so it never takes the model out for everyone.
    if (status !== 400) floor.onReject?.(model);
    return { value, model: floorModel };
  }
}

export interface StreamRouteResult {
  /** The real SDK stream: `for await`, `.on()` chaining, `.finalMessage()` all work. */
  stream: MessageStream;
  tier: Tier;
  model: string;
}

/**
 * Open a stream on the given tier: validate, resolve the model, normalize for
 * it, call `messages.stream`. Returns the untouched SDK handle — the caller owns
 * consumption, and there is no retry once bytes flow.
 *
 * The resolved `tier`/`model` come back so callers record and report what was
 * actually sent rather than re-deriving it alongside.
 */
export function startRouteStream(
  client: Anthropic,
  apiParams: Record<string, unknown>,
  tier: Tier,
  models: Record<Tier, string>,
  opts: { requestOptions?: { headers: Record<string, string> } } = {},
): StreamRouteResult {
  if (TIER_ORDER.indexOf(tier) < 0) throw unknownTierError(tier);
  const model = models[tier];

  const stream = client.messages.stream(
    normalizeParamsForTier({ ...apiParams, model }, tier) as Anthropic.MessageStreamParams,
    opts.requestOptions,
  );

  return { stream, tier, model };
}

export async function executeRoute(
  client: Anthropic,
  apiParams: Record<string, unknown>,
  startTier: Tier,
  models: Record<Tier, string>,
  opts: ExecuteRouteOptions,
): Promise<RouteResult> {
  const startIndex = TIER_ORDER.indexOf(startTier);
  // An unknown tier would start the loop at -1 and send `model: undefined`.
  if (startIndex < 0) throw unknownTierError(startTier);
  // The rate-limit walk-up stops where escalation stops. Fable is 2x opus and
  // nothing measured says a 429 on opus is a reason to pay it — the loop used
  // to run to the end of TIER_ORDER, so the library default (`fallback: true`)
  // silently walked opus traffic onto fable. A start tier above the ceiling
  // (an explicit fable pin) still runs exactly once.
  const ceiling = Math.max(startIndex, TIER_ORDER.indexOf(ESCALATION_CEILING));
  let lastError: unknown;

  const create = (tier: Tier) =>
    withFloor(tier, models[tier], opts.floor, (model) =>
      client.messages.create(
        normalizeParamsForTier({ ...apiParams, model }, tier) as Anthropic.MessageCreateParamsNonStreaming,
        opts.requestOptions,
      ),
    );

  for (let i = startIndex; i <= ceiling; i++) {
    const tier = TIER_ORDER[i]!;
    const fallbackUsed = i !== startIndex;

    try {
      const { value: response, model } = await create(tier);

      // Escalate only on the originally-classified tier's first response — never
      // after a rate-limit walk-up, which has already moved us up a tier.
      const decision = shouldRetry(response, tier);
      if (decision.retry && !fallbackUsed) {
        const escalated = nextTier(tier);
        if (escalated) {
          // Escalation is best-effort: if the escalated call fails (e.g. its
          // tier is rate-limited), serve the truncated/refused-but-real original
          // rather than letting the error escape into the outer catch, where a
          // RateLimitError would discard the response we already have and
          // re-walk the tiers.
          try {
            const { value: retryResponse, model: escalatedModel } = await create(escalated);
            return {
              response: retryResponse,
              tier: escalated,
              model: escalatedModel,
              fallbackUsed: true,
              retried: true,
              retryReason: decision.reason,
            };
          } catch {
            return { response, tier, model, fallbackUsed, retried: false, retryReason: null };
          }
        }
      }

      return { response, tier, model, fallbackUsed, retried: false, retryReason: null };
    } catch (err) {
      lastError = err;
      if (
        opts.fallbackOnRateLimit &&
        err instanceof Anthropic.RateLimitError &&
        i < ceiling
      ) {
        continue;
      }
      throw err;
    }
  }

  throw lastError ?? new Error('[claude-router] executeRoute exhausted all tiers without a response');
}
