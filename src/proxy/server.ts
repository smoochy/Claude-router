import { Hono } from 'hono';
import Anthropic from '@anthropic-ai/sdk';
import { handleMessages, handlePassthrough, registerAgent, routeHistory, routeCounters, type HandlerConfig } from './handler.js';
import { getVersion } from './cli-config.js';
import { renderDashboard, parseRefresh, FILTER_NAMES, TIME_WINDOWS, type DashboardFilters } from './dashboard.js';
import { readHistoryTail, readLifetimeStatsAsync } from './history.js';
import { buildHealth, formatStatusLine } from './health.js';
import { localGuard, requireJson } from './local-guard.js';

export function createProxyApp(
  config: HandlerConfig,
  providerClient: Anthropic | null = null,
  opts: { allowAnyHost?: boolean } = {},
): Hono {
  const app = new Hono();
  app.use('*', localGuard(opts));
  app.use('/v1/messages', requireJson);
  app.use('/api/agents', requireJson);
  // routingMode is optional on HandlerConfig (tests built pre-dating it still
  // construct configs with only `forceRoute`) — buildHealth needs it resolved.
  const health = {
    ...config,
    routingMode: config.routingMode ?? (config.forceRoute ? ('route' as const) : ('observe' as const)),
    version: getVersion(),
  };

  // Deliberately NO CORS middleware, and not CORS alone either: a wildcard let
  // any webpage in the operator's browser POST /v1/messages to localhost and
  // read the response, and with bedrock/vertex that spends the operator's cloud
  // credentials with no authentication. Absent CORS only blocks the *read*; the
  // request is still sent, and DNS rebinding makes the read same-origin. The
  // boundary is `localGuard` (Host allow-list, Origin and Sec-Fetch-Site) plus
  // `requireJson` on the POST routes; do not add cors() back.

  // `models` is read per call: the hourly refresh reassigns it on `config`, not on the startup copy.
  app.get('/health', (c) => c.json(buildHealth({ ...health, models: config.models }, routeHistory, routeCounters.recorded)));

  // Preformatted statusline text for the shell statusline command — plain text,
  // so the installed `curl` one-liner needs no JSON parsing (no jq/python).
  app.get('/statusline', (c) => c.text(formatStatusLine(buildHealth(health, routeHistory, routeCounters.recorded))));

  app.get('/api/last-route', (c) => {
    const last = routeHistory[routeHistory.length - 1] ?? null;
    return c.json(last);
  });

  // The plugin's SubagentStart hook reports each subagent's agent type here so
  // the `agents` config mapping can pin third-party agents by name. Loopback
  // only by virtue of the bind address; the payload is two short strings.
  app.post('/api/agents', async (c) => {
    let body: Record<string, unknown>;
    try {
      body = (await c.req.json()) as Record<string, unknown>;
    } catch {
      return c.json({ error: { type: 'invalid_request_error', message: 'Request body is not valid JSON' } }, 400);
    }
    const { agentId, agentType, sessionId } = body;
    const short = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 200;
    if (!short(agentId) || !short(agentType)) {
      return c.json({ error: { type: 'invalid_request_error', message: 'agentId and agentType are required strings' } }, 400);
    }
    registerAgent(agentId, agentType, short(sessionId) ? sessionId : undefined);
    return c.body(null, 204);
  });

  // Relative, so a custom --port or bind address needs no reconstruction. 302, not
  // 308: a permanent redirect would be cached by the browser. The query string
  // rides along, so `/?scope=all` lands on the same dashboard view.
  app.get('/', (c) => c.redirect('/dashboard' + new URL(c.req.url).search, 302));

  app.get('/dashboard', async (c) => {
    // Async + chunked: the first read folds the whole ledger and must not block /v1/messages.
    const lifetime = config.historyFile ? await readLifetimeStatsAsync(config.historyFile) : undefined;
    const requestedWindow = c.req.query('window');
    const window = (TIME_WINDOWS as readonly string[]).includes(requestedWindow ?? '')
      ? (requestedWindow as DashboardFilters['window'])
      : undefined;
    const filters: DashboardFilters = {
      // `tier=a&tier=b` shows only those, `tier_ne=x` hides x; a lone `tier=a` is the old single-value link.
      ...Object.fromEntries(FILTER_NAMES.map((n) => [n, {
        // Old links: mode=all meant no constraint, mode=unknown the lines without a routingMode.
        inc: (c.req.queries(n) ?? []).filter((v) => v && !(n === 'mode' && v === 'all')).map((v) => (n === 'mode' && v === 'unknown' ? '__none__' : v)),
        exc: (c.req.queries(`${n}_ne`) ?? []).filter(Boolean),
      }])),
      window,
      // Last value wins (old checkbox links carried auto=0&auto=1).
      auto: parseRefresh(c.req.queries('auto')?.at(-1)),
      scope: c.req.query('scope') === 'all' ? 'all' : 'session',
    };
    // 'all' swaps the in-memory rows for the tail of the ledger; lifetime cards stay as-is.
    const rows = filters.scope === 'all' && config.historyFile ? readHistoryTail(config.historyFile) : routeHistory;
    return c.html(renderDashboard(rows, lifetime, filters, config.models.opus, health.version, config.pricing));
  });

  app.post('/v1/messages', (c) => handleMessages(c, config, providerClient));

  // Registered LAST, so every route above still wins on first match. Everything
  // else belongs to the origin, not to us: the non-routable /v1 endpoints
  // (count_tokens, model listing, …) and the paths outside /v1 alike — Claude
  // Code probes `HEAD /api/hello` on startup and also calls /api/organizations.
  // Scoping this to /v1/* made the router answer 404 for endpoints the origin
  // serves, which is a failure we invented rather than one the client would hit.

  // The paths this proxy answers itself, reserved on *every* method. Route
  // ordering only protects each one for the method it registers: `GET /dashboard`
  // matches above, `POST /dashboard` does not — it reaches the catch-all, and
  // handlePassthrough forwards it to api.anthropic.com with the operator's
  // x-api-key attached. Reaching here on one of these means the method is wrong,
  // not that the path belongs to the origin.
  const routerSurface = new Set(['/health', '/statusline', '/api/last-route', '/api/agents', '/dashboard']);
  app.all('*', (c) => {
    if (routerSurface.has(c.req.path)) {
      return c.json(
        { error: { type: 'invalid_request_error', message: `${c.req.method} ${c.req.path} is not allowed` } },
        405,
      );
    }
    return handlePassthrough(c, config);
  });

  return app;
}
