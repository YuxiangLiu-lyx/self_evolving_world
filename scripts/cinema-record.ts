import { spawn, spawnSync } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';
import type { Page } from '@playwright/test';
import { SERVER_SOURCE } from './demo-build.js';

/**
 * Records the cinema shots of a built viewer: one 1920 × 1080 video per shot (autoplay,
 * from page load to the source card) and, with `--screenshots`, every beat at 1920 × 1080
 * and 1280 × 720. Output goes below `dist/`, which git ignores. Nothing calls a model and
 * the archives are only read by the browser's verifying replay.
 *
 *   pnpm cinema:record [--out DIR] [--shots id,id] [--screenshots] [--no-video] [--skip-build]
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
  const out = resolve(option('--out') ?? CINEMA_DIRECTORY);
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
    ).json()) as { shots: { id: string }[] };
    const wanted = option('--shots')?.split(',');
    const shots = published.shots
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
        const scratch = mkdtempSync(join(tmpdir(), 'cinema-video-'));
        const context = await browser.newContext({
          viewport: { width: 1920, height: 1080 },
          recordVideo: { dir: scratch, size: { width: 1920, height: 1080 } },
        });
        const page = await context.newPage();
        await page.goto(
          `${server.base}/cinema.html?shot=${shot.id}&autoplay=1`,
        );
        await page.waitForFunction(
          () =>
            document.querySelector<HTMLElement>('#cinema')?.dataset.arrived ===
            'true',
          null,
          { timeout: 300_000 },
        );
        const started = Date.now();
        await page.waitForFunction(
          () =>
            document.querySelector<HTMLElement>('#cinema')?.dataset.state ===
            'ended',
          null,
          { timeout: 900_000, polling: 250 },
        );
        // Hold the source card briefly before the video ends.
        await page.waitForTimeout(2500);
        entry.seconds = Math.round((Date.now() - started) / 100) / 10;
        entry.steps = Number(await state(page, 'steps'));
        const video = page.video();
        await context.close();
        const file = join(out, `${String(shot.number)}-${shot.id}.webm`);
        await video?.saveAs(file);
        rmSync(scratch, { recursive: true, force: true });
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
          await page.goto(`${server.base}/cinema.html?shot=${shot.id}`);
          entry.steps = await stepThrough(page, folder, shot.id);
          await page.close();
          console.log(`${shot.id}: ${String(entry.steps)} beats at ${folder}`);
        }
      summary.push(entry);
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
