import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  cinemaRuns,
  parseOptions,
  statusVerdict,
  walkthroughLinks,
} from './demo-check.js';

describe('demo check', () => {
  it('rehearses in the installed Google Chrome by default, on its own port', () => {
    expect(parseOptions([])).toEqual({
      browser: 'chrome',
      only: 'all',
      cut: 'both',
      port: 4189,
    });
    expect(
      parseOptions([
        '--browser',
        'webkit',
        '--only',
        'pages',
        '--port',
        '4200',
      ]),
    ).toMatchObject({ browser: 'webkit', only: 'pages', port: 4200 });
    expect(() => parseOptions(['--browser', 'netscape'])).toThrow(
      'Unknown browser netscape',
    );
    expect(() => parseOptions(['--cut', 'short'])).toThrow('--cut');
  });

  it('opens every page that the demo script links to, once, without the cinema', () => {
    const links = walkthroughLinks(
      'Open [`a`](http://127.0.0.1:4180/observatory.html?experiment=ex24&round=1&actor=moss) ' +
        'and http://127.0.0.1:4180/observatory.html?experiment=ex24&round=1&actor=moss, ' +
        '[`c`](http://127.0.0.1:4180/cinema.html?shot=one-sentence-apart&cut=talk) and ' +
        '[story](http://127.0.0.1:4180/observatory-story.html?thread=lantern#segment-ex25-u0018). ' +
        'All links are relative to `http://127.0.0.1:4180/`.',
    );
    expect(links).toEqual([
      'observatory.html?experiment=ex24&round=1&actor=moss',
      'observatory-story.html?thread=lantern#segment-ex25-u0018',
    ]);
    // The real script links to the walkthrough's sixteen pages.
    const script = walkthroughLinks(
      readFileSync('docs/presentation/demo-script.md', 'utf8'),
    );
    expect(script.length).toBeGreaterThanOrEqual(10);
    expect(script).toContain(
      'observatory-compare.html?pair=ex23-ex24&round=70',
    );
  });

  it('steps through every shot, in the talk cut where a shot has one', () => {
    const spec = { shots: [{ id: 'a', talk: { seconds: 40 } }, { id: 'b' }] };
    expect(cinemaRuns(spec, 'both')).toEqual([
      { shot: 'a', talk: true },
      { shot: 'a', talk: false },
      { shot: 'b', talk: false },
    ]);
    expect(cinemaRuns(spec, 'talk')).toEqual([{ shot: 'a', talk: true }]);
    expect(cinemaRuns(spec, 'full')).toEqual([
      { shot: 'a', talk: false },
      { shot: 'b', talk: false },
    ]);
  });

  it('reads the status line as verified, failed or still waiting', () => {
    expect(statusVerdict('Verified recorded state through round 222')).toBe(
      'verified',
    );
    expect(statusVerdict('12 verified parts')).toBe('verified');
    expect(
      statusVerdict('Replay mismatch at 206. This browser rounds some math …'),
    ).toBe('failed');
    expect(statusVerdict('Archive unavailable (404).')).toBe('failed');
    expect(statusVerdict('Verifying saved state through round 222…')).toBe(
      'waiting',
    );
  });
});
