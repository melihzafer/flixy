// STAB-01: Sentry'ye giden veriden TMDB api_key / Authorization sızıntısını temizler.
const SECRET_PARAM_RE = /([?&](?:api_key|apikey|access_token)=)[^&#\s"']*/gi;
const BEARER_RE = /(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi;
const SENSITIVE_KEYS = new Set(['authorization', 'api_key', 'apikey', 'x-api-key', 'access_token']);

export function scrubString(value: string): string {
  return value.replace(SECRET_PARAM_RE, '$1[Filtered]').replace(BEARER_RE, '$1[Filtered]');
}

export function scrubValue(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return scrubString(value);
  if (value === null || typeof value !== 'object' || depth > 8) return value;
  if (Array.isArray(value)) return value.map((v) => scrubValue(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
    out[key] = SENSITIVE_KEYS.has(key.toLowerCase()) ? '[Filtered]' : scrubValue(v, depth + 1);
  }
  return out;
}

export function scrubSentryBreadcrumb<T>(breadcrumb: T): T {
  return scrubValue(breadcrumb) as T;
}

export function scrubSentryEvent<T>(event: T): T {
  return scrubValue(event) as T;
}
