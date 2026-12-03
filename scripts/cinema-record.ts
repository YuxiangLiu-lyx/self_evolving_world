import { spawn, spawnSync } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';
import type { Browser, Page } from '@playwright/test';
import { SERVER_SOURCE } from './demo-build.js';

/**
 * Records the cinema shots of a built viewer: one 1920 × 1080 video per shot (autoplay,
 * from page load to the source card) and, with `--screenshots`, every beat at 1920 × 1080
 * and 1280 × 720. Output goes below `dist/`, which git ignores. Nothing calls a model and
 * the archives are only read by the browser's verifying replay.
 *
 * `--cut talk` records the talk cut of the shots that have one, and one continuous video of
 * them in order, below `dist/cinema/talk/`.
 *
 *   pnpm cinema:record [--cut talk] [--out DIR] [--shots id,id] [--screenshots] [--no-video] [--skip-build]
 */
export const CINEMA_DIRECTORY = 'dist/cinema';
const PORT = 4181;
export const SCREEN_SIZES = [
  { width: 1920, height: 1080 },
  { width: 1280, height: 720 },
] as const;

interface Summary {
  shot: string;
  video: string | null;
  seconds: number | null;
  steps: number;
}

async function serve(
  site: string,
): Promise<{ base: string; stop: () => void }> {
  const folder = mkdtempSync(join(tmpdir(), 'cinema-serve-'));
  writeFileSync(join(folder, 'serve.mjs'), SERVER_SOURCE);
  const child: ChildProcess = spawn(
    process.execPath,
    [join(folder, 'serve.mjs'), '--root', site, '--port', String(PORT)],
    { stdio: 'ignore' },
  );
  const base = `http://127.0.0.1:${String(PORT)}`;
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`${base}/cinema.html`)).ok)
        return {
          base,
          stop: () => {
            child.kill();
            rmSync(folder, { recursive: true, force: true });
          },
        };
    } catch {
      // Not listening yet.
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  child.kill();
  throw new Error('The local viewer server did not start.');
}

const state = (page: Page, name: string) =>
  page.locator('#cinema').getAttribute(`data-${name}`);

/** When the first shot of a filmed page began to play. */
const begun = new WeakMap<Page, number>();

/** The ffmpeg that Playwright installs for its own recordings, or one on the PATH. */
function ffmpeg(): string | null {
  const cache = join(
    homedir(),
    process.platform === 'darwin' ? 'Library/Caches' : '.cache',
    'ms-playwright',
  );
  const found = existsSync(cache)
    ? readdirSync(cache)
        .filter((d) => d.startsWith('ffmpeg-'))
        .sort()
        .flatMap((d) =>
          readdirSync(join(cache, d))
            .filter((f) => f.startsWith('ffmpeg'))
            .map((f) => join(cache, d, f)),
        )
        .at(-1)
    : undefined;
  if (found) return found;
  return spawnSync('ffmpeg', ['-version']).status === 0 ? 'ffmpeg' : null;
}

/** Waits until a shot has played by itself; its seconds from the first beat to the end. */
async function played(page: Page, shot: string): Promise<number> {
  const at = (name: string, value: string) =>
    page.waitForFunction(
      ([id, key, wanted]) => {
        const root = document.querySelector<HTMLElement>('#cinema');
        return root?.dataset.shot === id && root.dataset[key] === wanted;
      },
      [shot, name, value] as const,
      { timeout: 900_000, polling: 50 },
    );
  // The presenter controls stay out of the picture.
  await page.addStyleTag({ content: '.cinema-hud { display: none; }' });
  await at('arrived', 'true');
  const started = Date.now();
  begun.set(page, begun.get(page) ?? started);
  await at('state', 'ended');
  const seconds = Math.round((Date.now() - started) / 100) / 10;
  // The last card stays a moment longer; this tail is not part of the playing time.
  await page.waitForTimeout(2000);
  return seconds;
}

/** Films one page at 1920 × 1080 into a file. */
async function film(
  browser: Browser,
  file: string,
  play: (page: Page) => Promise<void>,
): Promise<void> {
  const size = { width: 1920, height: 1080 };
  const scratch = mkdtempSync(join(tmpdir(), 'cinema-video-'));
  const context = await browser.newContext({
    viewport: size,
    recordVideo: { dir: scratch, size },
  });
  const page = await context.newPage();
  const opened = Date.now();
  await play(page);
  const video = page.video();
  await context.close();
  // Cut the dark seconds in which the page verifies its rounds.
  const lead = Math.max(0, ((begun.get(page) ?? opened) - opened) / 1000 - 0.3);
  const raw = join(scratch, 'raw.webm');
  await video?.saveAs(raw);
  const tool = ffmpeg();
  const cut =
    tool &&
    spawnSync(tool, [
      ...['-y', '-ss', lead.toFixed(2), '-i', raw],
      ...['-c:v', 'libvpx-vp9', '-b:v', '10M', '-deadline', 'realtime'],
      ...['-cpu-used', '4', '-row-mt', '1', file],
    ]).status === 0;
  if (!cut) {
    console.log(`Not trimmed: the first ${lead.toFixed(1)} s show loading.`);
    copyFileSync(raw, file);
  }
  rmSync(scratch, { recursive: true, force: true });
}

async function stepThrough(
  page: Page,
  out: string,
  shot: string,
): Promise<number> {
  await page.waitForFunction(
    () =>
      document.querySelector<HTMLElement>('#cinema')?.dataset.arrived ===
      'true',
    null,
    { timeout: 300_000 },
  );
  const steps = Number(await state(page, 'steps'));
  for (let i = 0; i < steps; i++) {
    if (i) {
      await page.keyboard.press('ArrowRight');
      await page.waitForFunction(
        (n) => {
          const root = document.querySelector<HTMLElement>('#cinema');
          return (
            root?.dataset.step === String(n) && root.dataset.arrived === 'true'
          );
        },
        i,
        { timeout: 60_000 },
      );
    }
    // Let the camera settle and the presenter controls fade out.
    await page.waitForTimeout(3100);
    const kind = (await state(page, 'kind')) ?? 'beat';
    await page.screenshot({
      path: join(out, `${shot}-${String(i).padStart(2, '0')}-${kind}.png`),
    });
  }
  return steps;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2).filter((a) => a !== '--');
  const option = (name: string) => {
    const at = args.indexOf(name);
    return at >= 0 ? args[at + 1] : undefined;
  };
  const talk = option('--cut') === 'talk';
  const out = resolve(
    option('--out') ?? join(CINEMA_DIRECTORY, talk ? 'talk' : ''),
  );
  const query = talk ? '&cut=talk' : '';
  const site = resolve('apps/viewer/dist');
  if (
    !args.includes('--skip-build') ||
    !existsSync(join(site, 'cinema.html'))
  ) {
    const build = spawnSync('pnpm', ['build'], { stdio: 'inherit' });
    if (build.status !== 0) process.exit(build.status ?? 1);
  }
  const server = await serve(site);
  const browser = await chromium.launch();
  try {
    const published = (await (
      await fetch(`${server.base}/presentation/cinema/shots.json`)
    ).json()) as { shots: { id: string; talk: unknown }[] };
    const wanted = option('--shots')?.split(',');
    const shots = published.shots
      .filter((s) => !talk || s.talk)
      .map((s, i) => ({ id: s.id, number: i + 1 }))
      .filter((s) => !wanted || wanted.includes(s.id));
    mkdirSync(out, { recursive: true });
    const summary: Summary[] = [];
    for (const shot of shots) {
      const entry: Summary = {
        shot: shot.id,
        video: null,
        seconds: null,
        steps: 0,
      };
      if (!args.includes('--no-video')) {
        const file = join(out, `${String(shot.number)}-${shot.id}.webm`);
        await film(browser, file, async (page) => {
          await page.goto(
            `${server.base}/cinema.html?shot=${shot.id}&autoplay=1${query}`,
          );
          entry.seconds = await played(page, shot.id);
          entry.steps = Number(await state(page, 'steps'));
        });
        entry.video = file;
        console.log(`${shot.id}: ${String(entry.seconds)} s -> ${file}`);
      }
      if (args.includes('--screenshots'))
        for (const size of SCREEN_SIZES) {
          const folder = join(
            out,
            'screenshots',
            `${String(size.width)}x${String(size.height)}`,
          );
          mkdirSync(folder, { recursive: true });
          const page = await browser.newPage({ viewport: size });
          await page.goto(
            `${server.base}/cinema.html?shot=${shot.id}${query}&autoplay=0`,
          );
          entry.steps = await stepThrough(page, folder, shot.id);
          await page.close();
          console.log(`${shot.id}: ${String(entry.steps)} beats at ${folder}`);
        }
      summary.push(entry);
    }
    if (talk && !args.includes('--no-video') && !wanted) {
      // The three shots in one take, switched as the presenter would.
      const entry: Summary = { shot: 'all', video: null, seconds: 0, steps: 0 };
      const file = join(out, 'all-in-one.webm');
      await film(browser, file, async (page) => {
        for (const [i, shot] of shots.entries()) {
          if (i) await page.keyboard.press(String(i + 1));
          else
            await page.goto(
              `${server.base}/cinema.html?shot=${shot.id}${query}`,
            );
          entry.seconds =
            Math.round(
              ((entry.seconds ?? 0) + (await played(page, shot.id))) * 10,
            ) / 10;
          entry.steps += Number(await state(page, 'steps'));
        }
      });
      entry.video = file;
      summary.push(entry);
      console.log(`all in one: ${String(entry.seconds)} s -> ${file}`);
    }
    writeFileSync(
      join(out, 'summary.json'),
      `${JSON.stringify(summary, null, 2)}\n`,
    );
  } finally {
    await browser.close();
    server.stop();
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch((error: unknown) => {
    console.error(error);
    process.exit(1);
  });
