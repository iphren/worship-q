import { DOMParser, type Element } from '@xmldom/xmldom';
import { describe, expect, it } from 'vitest';
import { fontConfig, type FontConfigOptions } from './convert';

const linux: FontConfigOptions = {
  platform: 'linux',
  home: '/home/node',
  workDir: '/data/work',
  fontDirs: ['/data/fonts'],
};
const mac: FontConfigOptions = { ...linux, platform: 'darwin', home: '/Users/someone' };

const parse = (options: FontConfigOptions) =>
  new DOMParser().parseFromString(fontConfig(options), 'text/xml');

const elements = (parent: { getElementsByTagName(name: string): unknown }, name: string) =>
  Array.from(parent.getElementsByTagName(name) as ArrayLike<Element>);

/** The alias for `family`, as fontconfig reads it. */
function alias(options: FontConfigOptions, family: string) {
  const found = elements(parse(options), 'alias').find(
    (a) => elements(a, 'family')[0]?.textContent === family,
  );
  if (!found) return null;
  const list = (name: string) =>
    elements(found, name).flatMap((el) => elements(el, 'family').map((f) => f.textContent));
  return { accept: list('accept'), prefer: list('prefer') };
}

/** The <match> rules, each as its tests and edits. */
function rules(options: FontConfigOptions) {
  return elements(parse(options), 'match').map((match) => ({
    tests: elements(match, 'test').map((t) => ({
      qual: t.getAttribute('qual'),
      name: t.getAttribute('name'),
      compare: t.getAttribute('compare'),
      value: elements(t, 'string')[0]?.textContent,
    })),
    edits: elements(match, 'edit').map((e) => ({
      name: e.getAttribute('name'),
      mode: e.getAttribute('mode'),
      values: elements(e, 'string').map((s) => s.textContent),
    })),
  }));
}

/** The fonts a rule puts in the family list, and where, when `test` matches it. */
function inserted(options: FontConfigOptions, test: Record<string, string | null>) {
  const found = rules(options).find((r) =>
    r.tests.some((t) => Object.entries(test).every(([k, v]) => t[k as keyof typeof t] === v)),
  );
  const edit = found?.edits.find((e) => e.name === 'family');
  return edit && { mode: edit.mode, values: edit.values };
}

describe('the fonts LibreOffice is given', () => {
  it.each([
    ['Linux', linux],
    ['macOS', mac],
  ])('falls back from Aptos to Carlito, which is near its widths, on %s', (_, options) => {
    // Without it, Aptos text is set in DejaVu Sans on Linux, which is far wider, and runs
    // off the slide.
    for (const family of ['Aptos', 'Aptos Display', 'Aptos Light']) {
      expect(alias(options, family)?.accept[0]).toBe('Carlito');
    }
  });

  it('keeps a font that is installed rather than its stand-in', () => {
    // An <accept> list comes after the font itself; a <prefer> list would replace it even
    // when the church has added it.
    for (const family of ['Aptos', '楷体', 'SimSun', 'Microsoft YaHei']) {
      const found = alias(linux, family);
      expect(found?.accept.length).toBeGreaterThan(0);
      expect(found?.prefer).toEqual([]);
    }
  });

  it.each([
    ['Linux', linux],
    ['macOS', mac],
  ])('reads the fonts a church adds on %s', (_, options) => {
    const dirs = elements(parse(options), 'dir').map((d) => d.textContent);
    expect(dirs).toContain('/data/fonts');
  });

  it('puts a narrow font ahead of the wide default for fonts the server lacks', () => {
    // Debian's settings fill in DejaVu Sans or DejaVu Serif, both far wider than most fonts,
    // after a font that is not installed. Where DejaVu is a fallback (not the font asked
    // for), a narrower font goes in front of it.
    expect(inserted(linux, { qual: 'not_first', name: 'family', value: 'DejaVu Sans' })).toEqual({
      mode: 'prepend',
      values: ['Carlito'],
    });
    expect(inserted(linux, { qual: 'not_first', name: 'family', value: 'DejaVu Serif' })).toEqual({
      mode: 'prepend',
      values: ['Liberation Serif'],
    });
  });

  it.each(['Narrow', 'Condensed'])('sets a %s font the server lacks in a narrow font', (word) => {
    // Straight after the font asked for, so it wins over any other fallback.
    expect(
      inserted(linux, { qual: 'first', name: 'family', compare: 'contains', value: word }),
    ).toEqual({ mode: 'append', values: ['Liberation Sans Narrow'] });
  });

  it('falls back to a narrow font where the system sets no default', () => {
    // macOS has no default font for fontconfig, which then picks any installed font: Aptos
    // came out in a Japanese font far wider than it.
    const last = rules(mac).find((r) =>
      r.edits.some((e) => e.name === 'family' && e.mode === 'append_last'),
    );
    expect(last?.tests).toEqual([]);
    expect(last?.edits[0]?.values).toEqual(['Carlito', 'Liberation Sans', 'Arial']);
  });
});
