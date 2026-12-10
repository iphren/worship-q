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
});
