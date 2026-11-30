/**
 * Published presentation data of the culture archives: a read-only index built at
 * build time from retained archive files (see `scripts/presentation-assets.ts`).
 * It never carries model inputs or responses, only identifiers and verbatim fields.
 */
export const PRESENTATION_VERSION = 1;
export const PRESENTATION_INDEX = 'presentation/culture/index.json';
export const presentationPath = (id: string): string =>
  `presentation/culture/${id}.json`;

export interface PresentationIndex {
  version: typeof PRESENTATION_VERSION;
  runs: string[];
}
/** One run. `calls` holds the accepted ordinary call of each decision as
 * `[actor, decision tick, call id]`. */
export interface RunPresentation {
  version: typeof PRESENTATION_VERSION;
  id: string;
  calls: [string, number, string][];
}

const record = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid presentation data.');
  return value as Record<string, unknown>;
};
const runId = (value: unknown): string => {
  if (typeof value !== 'string' || !/^ex[1-9]\d*$/.test(value))
    throw new Error('Invalid presentation run.');
  return value;
};
export function parsePresentationIndex(value: unknown): PresentationIndex {
  const data = record(value);
  if (data.version !== PRESENTATION_VERSION || !Array.isArray(data.runs))
    throw new Error('Invalid presentation index.');
  return { version: PRESENTATION_VERSION, runs: data.runs.map(runId) };
}
export function parseRunPresentation(value: unknown): RunPresentation {
  const data = record(value);
  if (data.version !== PRESENTATION_VERSION || !Array.isArray(data.calls))
    throw new Error('Invalid run presentation.');
  const calls = data.calls.map((entry): [string, number, string] => {
    if (
      !Array.isArray(entry) ||
      entry.length !== 3 ||
      typeof entry[0] !== 'string' ||
      !Number.isSafeInteger(entry[1]) ||
      typeof entry[2] !== 'string'
    )
      throw new Error('Invalid call attribution.');
    return [entry[0], entry[1] as number, entry[2]];
  });
  return { version: PRESENTATION_VERSION, id: runId(data.id), calls };
}

/** Loads the run's presentation, or null when the run has none. The index is
 * read once, so archives without data cause no further request. */
export function presentationLoader(
  fetcher: (path: string) => Promise<unknown> = async (path) => {
    const response = await fetch(`./${path}`, { cache: 'no-store' });
    if (!response.ok)
      throw new Error(
        `Presentation data unavailable (${String(response.status)}).`,
      );
    return (await response.json()) as unknown;
  },
) {
  let index: Promise<Set<string>> | undefined;
  const runs = new Map<string, Promise<RunPresentation>>();
  return async (id: string): Promise<RunPresentation | null> => {
    index ??= fetcher(PRESENTATION_INDEX).then(
      (value) => new Set(parsePresentationIndex(value).runs),
    );
    if (!(await index).has(id)) return null;
    let run = runs.get(id);
    if (!run) {
      run = fetcher(presentationPath(id)).then((value) => {
        const parsed = parseRunPresentation(value);
        if (parsed.id !== id) throw new Error('Presentation run mismatch.');
        return parsed;
      });
      runs.set(id, run);
    }
    return run;
  };
}
