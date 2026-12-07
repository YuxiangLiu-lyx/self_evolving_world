import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium, firefox, webkit } from '@playwright/test';
import type { Browser, Page } from '@playwright/test';
import { DEMO_DIRECTORY, DEMO_PORT } from './demo-build.js';

/*
 * A presentation rehearsal: plays the built offline demo (`pnpm demo:build`) in a real
 * browser, as on the day. Every walkthrough link of the demo script is opened until its
 * replay is verified, and every cinema shot is stepped through in its talk and complete
 * cuts. Any replay mismatch, page error, failed request or request to another host fails
 * the check. The default browser is the installed Google Chrome.
 *
 *   pnpm demo:check [-- --browser chrome|msedge|chromium|webkit|firefox]
 *                   [--only pages|cinema] [--cut talk|full|both] [--port N]
 */

export type BrowserName =
  'chrome' | 'msedge' | 'chromium' | 'webkit' | 'firefox';
export interface CheckOptions {
  browser: BrowserName;
  only: 'all' | 'pages' | 'cinema';
  cut: 'talk' | 'full' | 'both';
  port: number;
}
export interface CheckResult {
  what: string;
  /** Seconds until the page or the shot's first step was verified and shown. */
  seconds: number | null;
  /** The slowest later step of a shot, in seconds. */
  slowest: number | null;
  steps: number;
  problems: string[];
}

const BROWSERS: readonly BrowserName[] = [
  'chrome',
  'msedge',
  'chromium',
  'webkit',
  'firefox',
];

export function parseOptions(args: readonly string[]): CheckOptions {
  const value = (name: string): string | undefined => {
    const at = args.indexOf(name);
    return at >= 0 ? args[at + 1] : undefined;
  };
  const browser = value('--browser') ?? 'chrome';
  if (!BROWSERS.includes(browser as BrowserName))
    throw new Error(`Unknown browser ${browser}; use ${BROWSERS.join(', ')}.`);
  const only = value('--only') ?? 'all';
  if (only !== 'all' && only !== 'pages' && only !== 'cinema')
    throw new Error('--only takes pages or cinema.');
  const cut = value('--cut') ?? 'both';
  if (cut !== 'talk' && cut !== 'full' && cut !== 'both')
    throw new Error('--cut takes talk, full or both.');
  const port = Number(value('--port') ?? String(DEMO_PORT + 9));
  if (!Number.isInteger(port) || port <= 0) throw new Error('Bad --port.');
  return { browser: browser as BrowserName, only, cut, port };
}

/** The pages the demo script links to, below the demo server, without the cinema. */
export function walkthroughLinks(markdown: string): string[] {
  const prefix = `http://127.0.0.1:${String(DEMO_PORT)}/`;
  const links = new Set<string>();
  for (const match of markdown.matchAll(
    /http:\/\/127\.0\.0\.1:\d+\/[^\s)`>\]]*/g,
  )) {
    // A bare link may end a sentence.
    const link = match[0].replace(/[.,;:]+$/, '');
    const path = link.startsWith(prefix) ? link.slice(prefix.length) : '';
    if (path && !path.startsWith('cinema.html')) links.add(path);
  }
  return [...links];
}

/** Every cinema shot in the cuts to check: the talk cut where a shot has one. */
export function cinemaRuns(
  spec: unknown,
  cut: CheckOptions['cut'],
): { shot: string; talk: boolean }[] {
  const shots =
    (spec as { shots?: { id: string; talk?: unknown }[] }).shots ?? [];
  return shots.flatMap((s) => [
    ...(cut !== 'full' && s.talk ? [{ shot: s.id, talk: true }] : []),
    ...(cut !== 'talk' ? [{ shot: s.id, talk: false }] : []),
  ]);
}

/** A status line that ends the wait: verified, or a failure the page reports. */
export function statusVerdict(
  status: string,
): 'verified' | 'failed' | 'waiting' {
  if (/mismatch|failed|could not|unavailable/i.test(status)) return 'failed';
  if (/Verified|verified parts/.test(status)) return 'verified';
  return 'waiting';
}

async function launch(name: BrowserName): Promise<Browser> {
  if (name === 'chrome' || name === 'msedge')
    return chromium.launch({ channel: name });
  return { chromium, webkit, firefox }[name].launch();
}

async function serve(root: string, port: number): Promise<ChildProcess> {
  const server = spawn(process.execPath, [
    join(root, 'serve.mjs'),
    '--port',
    String(port),
  ]);
  await new Promise<void>((done, fail) => {
    let text = '';
    server.stdout.on('data', (c: Buffer) => {
      if (c.toString().includes('Offline viewer ready')) done();
    });
    server.stderr.on('data', (c: Buffer) => (text += c.toString()));
    server.on('exit', (code) => {
      fail(
        new Error(`The demo server exited (${String(code)}): ${text.trim()}`),
      );
    });
  });
  return server;
}

/** Opens a page with every other host blocked and collects what goes wrong. */
async function open(
  browser: Browser,
  origin: string,
  path: string,
  size: { width: number; height: number },
): Promise<{
  page: Page;
  problems: string[];
  started: number;
  close: () => Promise<void>;
}> {
  const context = await browser.newContext({ viewport: size });
  const page = await context.newPage();
  const problems: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error')
      problems.push(`console: ${m.text().slice(0, 200)}`);
  });
  page.on('pageerror', (e) =>
    problems.push(`page error: ${e.message.slice(0, 200)}`),
  );
  page.on('response', (r) => {
    if (r.status() >= 400)
      problems.push(`HTTP ${String(r.status())}: ${r.url()}`);
  });
  await page.route('**/*', async (route) => {
    const url = route.request().url();
    if (url.startsWith(`${origin}/`) || /^(data|blob):/.test(url))
      await route.continue();
    else {
      problems.push(`other host: ${url}`);
      await route.fulfill({ status: 204, body: '' });
    }
  });
  const started = Date.now();
  await page.goto(`${origin}/${path}`);
  return { page, problems, started, close: () => context.close() };
}

const since = (t: number): number =>
  Number(((Date.now() - t) / 1000).toFixed(1));
const statusOf = async (page: Page): Promise<string> =>
  (
    (await page
      .locator('#status')
      .textContent()
      .catch(() => '')) ?? ''
  ).trim();

async function checkPage(
  browser: Browser,
  origin: string,
  path: string,
): Promise<CheckResult> {
  const { page, problems, started, close } = await open(browser, origin, path, {
    width: 1440,
    height: 900,
  });
  let seconds: number | null = null;
  try {
    await page.waitForFunction(
      () => {
        const s = document.querySelector('#status')?.textContent ?? '';
        return /Verified|verified parts|mismatch|failed|could not|unavailable/i.test(
          s,
        );
      },
      null,
      { timeout: 180_000 },
    );
    const status = await statusOf(page);
    if (statusVerdict(status) === 'verified') seconds = since(started);
    else problems.push(`status: ${status.slice(0, 300)}`);
  } catch {
    problems.push(
      `not verified within 180 s: ${(await statusOf(page)).slice(0, 200)}`,
    );
  }
  await close();
  return { what: path, seconds, slowest: null, steps: 0, problems };
}

async function checkShot(
  browser: Browser,
  origin: string,
  shot: string,
  talk: boolean,
): Promise<CheckResult> {
  const path = `cinema.html?shot=${shot}${talk ? '&cut=talk' : ''}&autoplay=0`;
  const { page, problems, started, close } = await open(browser, origin, path, {
    width: 1920,
    height: 1080,
  });
  const times: number[] = [];
  try {
    await page.waitForFunction(
      () => document.querySelector('#cinema')?.getAttribute('data-steps'),
      null,
      {
        timeout: 240_000,
      },
    );
    const steps = Number(
      await page.locator('#cinema').getAttribute('data-steps'),
    );
    for (let i = 0; i < steps; i++) {
      const from = i ? Date.now() : started;
      if (i) await page.keyboard.press('ArrowRight');
      await page.waitForFunction(
        (n) => {
          const s = document.querySelector('#status')?.textContent ?? '';
          if (/mismatch|failed|could not|unavailable/i.test(s)) return true;
          const r = document.querySelector<HTMLElement>('#cinema');
          return r?.dataset.step === String(n) && r.dataset.arrived === 'true';
        },
        i,
        { timeout: 240_000 },
      );
      const status = await statusOf(page);
      if (statusVerdict(status) === 'failed') {
        problems.push(`status: ${status.slice(0, 300)}`);
        break;
      }
      times.push(since(from));
    }
  } catch {
    problems.push(
      `stuck after ${String(times.length)} steps: ${(await statusOf(page)).slice(0, 200)}`,
    );
  }
  await close();
  return {
    what: `cinema ${shot} (${talk ? 'talk' : 'complete'} cut)`,
    seconds: times[0] ?? null,
    slowest: times.length > 1 ? Math.max(...times.slice(1)) : null,
    steps: times.length,
    problems,
  };
}

export async function demoCheck(
  options: CheckOptions,
  root = DEMO_DIRECTORY,
): Promise<CheckResult[]> {
  const demo = resolve(root);
  if (!existsSync(join(demo, 'serve.mjs')))
    throw new Error(`No offline demo in ${demo}; run pnpm demo:build first.`);
  const server = await serve(demo, options.port);
  const origin = `http://127.0.0.1:${String(options.port)}`;
  const results: CheckResult[] = [];
  const browser = await launch(options.browser);
  const report = (r: CheckResult) => {
    results.push(r);
    const time =
      r.seconds === null ? '   –  ' : `${r.seconds.toFixed(1).padStart(5)} s`;
    const slow =
      r.slowest === null ? '' : `, slowest step ${r.slowest.toFixed(1)} s`;
    console.log(
      `${r.problems.length ? 'FAIL' : 'ok  '} ${time}  ${r.what}${r.steps ? ` (${String(r.steps)} steps${slow})` : ''}`,
    );
    for (const p of r.problems) console.log(`       ${p}`);
  };
  try {
    console.log(
      `Checking ${demo} in ${options.browser} (${browser.version()}) at ${origin}`,
    );
    if (options.only !== 'cinema')
      for (const path of walkthroughLinks(
        readFileSync('docs/presentation/demo-script.md', 'utf8'),
      ))
        report(await checkPage(browser, origin, path));
    if (options.only !== 'pages')
      for (const { shot, talk } of cinemaRuns(
        JSON.parse(readFileSync('docs/presentation/cinema.json', 'utf8')),
        options.cut,
      ))
        report(await checkShot(browser, origin, shot, talk));
  } finally {
    await browser.close();
    server.kill();
  }
  return results;
}

async function main(): Promise<void> {
  const options = parseOptions(process.argv.slice(2).filter((a) => a !== '--'));
  const results = await demoCheck(options);
  const out = resolve('dist/demo-check');
  mkdirSync(out, { recursive: true });
  writeFileSync(
    join(out, `${options.browser}.json`),
    `${JSON.stringify(results, null, 2)}\n`,
  );
  const failed = results.filter((r) => r.problems.length);
  console.log(
    failed.length
      ? `${String(failed.length)} of ${String(results.length)} checks failed in ${options.browser}.`
      : `All ${String(results.length)} checks passed in ${options.browser}.`,
  );
  if (failed.length) process.exitCode = 1;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
