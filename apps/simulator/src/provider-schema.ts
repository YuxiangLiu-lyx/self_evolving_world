/**
 * Strict JSON validation of model output against the JSON Schema subset the experiments use:
 * type (single or list), properties, required, additionalProperties, items, enum, const, anyOf,
 * minimum, maximum, minItems, maxItems, minLength and maxLength. Strict means the whole reply is
 * one JSON value: no code fences, no prose, no trailing text.
 */
type Schema = Record<string, unknown>;
const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const typeOf = (value: unknown): string =>
  value === null
    ? 'null'
    : Array.isArray(value)
      ? 'array'
      : Number.isInteger(value)
        ? 'integer'
        : typeof value;
const matchesType = (value: unknown, type: string): boolean => {
  const actual = typeOf(value);
  return type === 'number'
    ? actual === 'number' || actual === 'integer'
    : actual === type;
};
const LIMIT = 8;

/** Validation errors with JSON paths (at most eight); empty when the value conforms. */
export function schemaErrors(
  value: unknown,
  schema: unknown,
  path = '$',
  out: string[] = [],
): string[] {
  if (out.length >= LIMIT || !isObject(schema)) return out;
  const s: Schema = schema;
  if (Array.isArray(s.anyOf)) {
    const options = s.anyOf as unknown[];
    if (
      !options.some((option) => schemaErrors(value, option, path).length === 0)
    )
      out.push(`${path}: matches none of the allowed forms`);
    return out;
  }
  if ('const' in s && JSON.stringify(value) !== JSON.stringify(s.const)) {
    out.push(`${path}: must be ${JSON.stringify(s.const)}`);
    return out;
  }
  if (Array.isArray(s.enum) && !s.enum.some((option) => option === value)) {
    out.push(
      `${path}: must be one of ${s.enum.map((o) => JSON.stringify(o)).join(', ')}`,
    );
    return out;
  }
  const types =
    typeof s.type === 'string'
      ? [s.type]
      : Array.isArray(s.type)
        ? (s.type as unknown[]).filter(
            (t): t is string => typeof t === 'string',
          )
        : [];
  if (types.length && !types.some((t) => matchesType(value, t))) {
    out.push(`${path}: expected ${types.join(' or ')}, got ${typeOf(value)}`);
    return out;
  }
  if (typeof value === 'number') {
    if (typeof s.minimum === 'number' && value < s.minimum)
      out.push(`${path}: must be at least ${String(s.minimum)}`);
    if (typeof s.maximum === 'number' && value > s.maximum)
      out.push(`${path}: must be at most ${String(s.maximum)}`);
  }
  if (typeof value === 'string') {
    if (typeof s.minLength === 'number' && value.length < s.minLength)
      out.push(`${path}: shorter than ${String(s.minLength)} characters`);
    if (typeof s.maxLength === 'number' && value.length > s.maxLength)
      out.push(`${path}: longer than ${String(s.maxLength)} characters`);
  }
  if (Array.isArray(value)) {
    if (typeof s.minItems === 'number' && value.length < s.minItems)
      out.push(`${path}: fewer than ${String(s.minItems)} items`);
    if (typeof s.maxItems === 'number' && value.length > s.maxItems)
      out.push(`${path}: more than ${String(s.maxItems)} items`);
    if (s.items !== undefined)
      value.forEach((item, i) =>
        schemaErrors(item, s.items, `${path}[${String(i)}]`, out),
      );
  }
  if (isObject(value)) {
    const properties = isObject(s.properties) ? s.properties : {};
    if (Array.isArray(s.required))
      for (const key of s.required)
        if (typeof key === 'string' && !(key in value))
          out.push(`${path}: missing required field "${key}"`);
    for (const [key, item] of Object.entries(value)) {
      if (key in properties)
        schemaErrors(item, properties[key], `${path}.${key}`, out);
      else if (s.additionalProperties === false)
        out.push(`${path}: unexpected field "${key}"`);
      else if (isObject(s.additionalProperties))
        schemaErrors(item, s.additionalProperties, `${path}.${key}`, out);
    }
  }
  return out.slice(0, LIMIT);
}

export type StrictJson =
  { ok: true; value: unknown } | { ok: false; error: string };
/** Parse a complete reply as one JSON value and validate it against the schema. */
export function parseStrictJson(text: string, schema: unknown): StrictJson {
  let value: unknown;
  try {
    value = JSON.parse(text) as unknown;
  } catch {
    const trimmed = text.trim();
    return {
      ok: false,
      error: !trimmed
        ? 'The reply is empty.'
        : trimmed.startsWith('```')
          ? 'The reply is wrapped in a code fence; return the bare JSON value.'
          : 'The reply is not a single valid JSON value.',
    };
  }
  const errors = schemaErrors(value, schema);
  return errors.length
    ? {
        ok: false,
        error: `The reply does not match the schema: ${errors.join('; ')}.`,
      }
    : { ok: true, value };
}

const UNSUPPORTED = new Set([
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'multipleOf',
  'minLength',
  'maxLength',
  'minItems',
  'maxItems',
  'pattern',
]);
/**
 * The schema sent to the Anthropic Messages API: numeric, length and array constraints removed
 * (they are checked locally by `schemaErrors`), type lists written as `anyOf` and every object
 * closed with `additionalProperties: false`, as structured outputs require.
 */
export function anthropicSchema(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(anthropicSchema);
  if (!isObject(schema)) return schema;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(schema)) {
    if (UNSUPPORTED.has(key)) continue;
    if (key === 'properties' && isObject(value))
      out.properties = Object.fromEntries(
        Object.entries(value).map(([k, v]) => [k, anthropicSchema(v)]),
      );
    else if (key === 'type' && Array.isArray(value)) continue;
    else out[key] = anthropicSchema(value);
  }
  if (Array.isArray(schema.type)) {
    const rest = Object.fromEntries(
      Object.entries(out).filter(([key]) => key !== 'anyOf'),
    );
    return {
      anyOf: (schema.type as unknown[]).map((type) => ({ ...rest, type })),
    };
  }
  if (schema.type === 'object') out.additionalProperties = false;
  return out;
}
