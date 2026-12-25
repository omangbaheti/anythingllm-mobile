/** RFC 7230 HTTP header field-name token. */
const HEADER_NAME_RE = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
/** CR/LF in a header value would cause header injection or a fetch TypeError. */
const HEADER_VALUE_INVALID_RE = /[\r\n]/;

export type CustomHeadersErrorCode =
  | 'invalid_json'
  | 'not_object'
  | 'invalid_name'
  | 'invalid_value';

export type CustomHeadersParseResult =
  | { ok: true; headers: Record<string, string> }
  | { ok: false; error: CustomHeadersErrorCode };

/**
 * Merges header maps left-to-right with case-insensitive key replacement so
 * user-supplied headers cleanly override defaults (e.g. `Authorization`, `User-Agent`)
 * without leaving duplicate keys that differ only in casing.
 */
export function mergeHeaders(
  ...layers: Array<Record<string, string> | undefined | null>
): Record<string, string> {
  const result: Record<string, string> = {};
  const keyByLower = new Map<string, string>();

  for (const layer of layers) {
    if (!layer) continue;
    for (const [rawKey, value] of Object.entries(layer)) {
      const lower = rawKey.toLowerCase();
      const existingKey = keyByLower.get(lower);
      if (existingKey && existingKey !== rawKey) delete result[existingKey];
      keyByLower.set(lower, rawKey);
      result[rawKey] = value;
    }
  }

  return result;
}

/**
 * Strictly parses and validates custom HTTP headers provided as either a JSON
 * string (from form input / storage) or a plain string-to-string record.
 * Empty / whitespace-only strings are valid and yield `{}`.
 */
export function parseCustomHeadersStrict(
  input?: string | Record<string, string> | null,
): CustomHeadersParseResult {
  if (input == null) return { ok: true, headers: {} };

  let raw: unknown;
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (!trimmed) return { ok: true, headers: {} };
    try {
      raw = JSON.parse(trimmed);
    } catch {
      return { ok: false, error: 'invalid_json' };
    }
  } else {
    raw = input;
  }

  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'not_object' };
  }

  const headers: Record<string, string> = {};
  const keyByLower = new Map<string, string>();

  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!key || !HEADER_NAME_RE.test(key)) {
      return { ok: false, error: 'invalid_name' };
    }
    if (typeof value !== 'string' || HEADER_VALUE_INVALID_RE.test(value)) {
      return { ok: false, error: 'invalid_value' };
    }
    const lower = key.toLowerCase();
    const existingKey = keyByLower.get(lower);
    if (existingKey && existingKey !== key) delete headers[existingKey];
    keyByLower.set(lower, key);
    headers[key] = value;
  }

  return { ok: true, headers };
}

/**
 * Best-effort parser used at request/client construction time. Invalid values
 * fall back to `{}` so constructing a provider from an in-progress edit never throws.
 */
export function parseCustomHeaders(
  input?: string | Record<string, string> | null,
): Record<string, string> {
  const parsed = parseCustomHeadersStrict(input);
  return parsed.ok ? parsed.headers : {};
}

/**
 * Formats a header record as pretty-printed JSON for editing in the raw JSON input.
 */
export function formatCustomHeaders(
  headers?: Record<string, string> | string | null,
): string {
  if (headers == null) return '';
  if (typeof headers === 'string') return headers;
  if (Object.keys(headers).length === 0) return '';
  return JSON.stringify(headers, null, 2);
}
