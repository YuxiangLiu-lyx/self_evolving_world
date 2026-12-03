import { inspect } from 'node:util';
import type { RoleId } from './provider-config.js';

export const REDACTED = '[REDACTED]';

/** Patterns of credentials that must never be printed even when they are not a stored key. */
const CREDENTIAL_PATTERNS: readonly RegExp[] = [
  /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/g,
  /\bsk-[A-Za-z0-9_-]{16,}/g,
  /("?(?:x-api-key|authorization|api[_-]?key)"?\s*[:=]\s*"?)[^"\s,}]{8,}/gi,
];

/** Replace every occurrence of each secret (8 characters or longer) by `[REDACTED]`. */
export function redactSecrets(text: string, secrets: Iterable<string>): string {
  let out = text;
  // Longest first, so a key that contains another is removed whole.
  for (const secret of [...secrets].sort((a, b) => b.length - a.length))
    if (secret.length >= 8) out = out.split(secret).join(REDACTED);
  return out;
}
/** `redactSecrets`, then every credential-shaped string. For errors and printed requests. */
export function redactCredentials(
  text: string,
  secrets: Iterable<string>,
): string {
  let out = redactSecrets(text, secrets);
  for (const pattern of CREDENTIAL_PATTERNS)
    out = out.replace(pattern, (match, prefix?: unknown) =>
      typeof prefix === 'string' && match.startsWith(prefix)
        ? `${prefix}${REDACTED}`
        : match.startsWith('Bearer')
          ? `Bearer ${REDACTED}`
          : REDACTED,
    );
  return out;
}

/**
 * The keys of one launcher process, per role, in memory only. A key is never written to disk,
 * serialized or printed: `JSON.stringify` and `util.inspect` show only which roles have one.
 * Keys must be entered again after a restart (or come from environment variables).
 */
export class KeyRing {
  readonly #keys = new Map<RoleId, string>();

  set(role: RoleId, key: string): void {
    const value = key.trim();
    if (!value) {
      this.#keys.delete(role);
      return;
    }
    if (value.length > 1000 || /\s/.test(value))
      throw new Error(`The ${role} key is malformed.`);
    this.#keys.set(role, value);
  }
  get(role: RoleId): string | undefined {
    return this.#keys.get(role);
  }
  has(role: RoleId): boolean {
    return this.#keys.has(role);
  }
  clear(): void {
    this.#keys.clear();
  }
  /** Remove every stored key from a text (evidence, model echoes). */
  redact(text: string): string {
    return redactSecrets(text, this.#keys.values());
  }
  /** Remove every stored key and credential-shaped string (errors, printed requests). */
  redactAll(text: string): string {
    return redactCredentials(text, this.#keys.values());
  }
  toJSON(): { roles: RoleId[] } {
    return { roles: [...this.#keys.keys()] };
  }
  [inspect.custom](): string {
    return `KeyRing { roles: [${[...this.#keys.keys()].join(', ')}], keys: ${REDACTED} }`;
  }
  toString(): string {
    return this[inspect.custom]();
  }
}

/** A printable form of an HTTP request: credential headers masked, keys removed from the body. */
export function printableRequest(
  url: string,
  headers: Record<string, string>,
  body: string,
  redact: (text: string) => string,
): string {
  const shown = Object.fromEntries(
    Object.entries(headers).map(([name, value]) => [
      name,
      /^(authorization|x-api-key|api-key)$/i.test(name) ? REDACTED : value,
    ]),
  );
  return redact(
    `POST ${url}\n${JSON.stringify(shown, null, 1)}\n${body.slice(0, 4000)}`,
  );
}
