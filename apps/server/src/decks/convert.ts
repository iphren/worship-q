/**
 * Turns a slide deck into images that fit the screen, one per click, plus each image's
 * text for phones and search.
 *
 * PowerPoint files are expanded into one slide per click (see `expandPptx`), laid out by
 * LibreOffice into a PDF, and drawn page by page by Ghostscript. Other presentation formats
 * are first converted to PowerPoint by LibreOffice, so their animations count too. A PDF
 * is drawn as it is.
 */
import { execFile } from 'node:child_process';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { promisify } from 'node:util';
import { expandPptx, type DeckPage } from './pptx';

const run = promisify(execFile);

export const DECK_EXTENSIONS = [
  '.pptx',
  '.ppsx',
  '.pptm',
  '.potx',
  '.ppt',
  '.pps',
  '.odp',
  '.key',
  '.pdf',
];
const OOXML = ['.pptx', '.ppsx', '.pptm', '.potx'];

export interface ConvertOptions {
  soffice: string;
  ghostscript: string;
  /** A folder for intermediate files, emptied first. */
  workDir: string;
  /** LibreOffice's settings folder, kept between conversions so it starts faster. */
  profileDir?: string;
  /** More folders of fonts for the slides, such as the ones a church adds. */
  fontDirs?: string[];
  maxWidth?: number;
  maxHeight?: number;
  jpegQuality?: number;
}

export interface ConvertedPage extends DeckPage {
  image: string;
  /** A small copy of the image, for phones. */
  thumbnail: string;
}

const THUMBNAIL_WIDTH = 320;
const THUMBNAIL_HEIGHT = 240;

export interface ConvertedDeck {
  pages: ConvertedPage[];
  width: number;
  height: number;
}

/**
 * Fonts that decks use but are rarely installed where they are converted, each with the
 * fonts that stand in for it when it is missing. Without these, LibreOffice falls back to
 * the system's sans-serif, which can be far wider and push text off the slide.
 *
 * Aptos, Office's default font since 2023, comes with Office, so servers rarely have it.
 * Carlito (Calibri's widths) is the nearest free font: about 4% narrower in regular and 8%
 * in bold, so text ends a little early rather than running over.
 *
 * Chinese decks are mostly set in Windows fonts. Each is replaced by a font of the same
 * style (楷 by 楷, 宋 by 宋, 黑 by 黑) where one is installed.
 */
const FONT_ALIASES: { families: string[]; replacements: string[] }[] = [
  {
    families: ['Aptos', 'Aptos Display', 'Aptos Light'],
    replacements: ['Carlito', 'Calibri'],
  },
  {
    families: [
      '楷体',
      'KaiTi',
      '楷体_GB2312',
      'KaiTi_GB2312',
      '华文楷体',
      'STKaiti',
      '標楷體',
      'DFKai-SB',
    ],
    replacements: [
      'Kaiti SC',
      'STKaiti',
      'Kaiti TC',
      'BiauKai',
      'FZKai-Z03S',
      'AR PL UKai CN',
      'AR PL UKai TW',
    ],
  },
  {
    families: [
      '宋体',
      'SimSun',
      '新宋体',
      'NSimSun',
      '华文宋体',
      'STSong',
      '仿宋',
      'FangSong',
      '仿宋_GB2312',
      '新細明體',
      'PMingLiU',
      '細明體',
      'MingLiU',
    ],
    replacements: [
      'Songti SC',
      'STSong',
      'Songti TC',
      'Noto Serif CJK SC',
      'AR PL UMing CN',
      'AR PL UMing TW',
    ],
  },
  {
    families: [
      '黑体',
      'SimHei',
      '微软雅黑',
      'Microsoft YaHei',
      '等线',
      'DengXian',
      '微軟正黑體',
      'Microsoft JhengHei',
      '华文黑体',
      'STHeiti',
    ],
    replacements: ['PingFang SC', 'Hiragino Sans GB', 'Heiti SC', 'Noto Sans CJK SC'],
  },
];

const escapeXml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * Narrow stand-ins for any other font the server lacks, so text set in it stays on the
 * slide: Carlito is narrower than nearly every common sans-serif (Arial and Helvetica are
 * 10% wider, Avenir 19%), and Liberation Serif than most serifs. Condensed fonts whose
 * names do not say so, such as Oswald, still come out wider.
 *
 * - A font named Narrow or Condensed gets Liberation Sans Narrow (Arial Narrow's widths),
 *   straight after the font itself.
 * - Debian fills in DejaVu Sans or DejaVu Serif after a missing font, which are among the
 *   widest fonts (DejaVu Sans is 25% wider than Carlito). Where DejaVu is filled in rather
 *   than asked for, Carlito or Liberation Serif goes in front of it. A font Debian does not
 *   know as serif counts as sans-serif.
 * - macOS fills in nothing, and fontconfig then picks any font, so Carlito, Liberation Sans
 *   and Arial go last.
 */
const FALLBACK_RULES = [
  ...['Narrow', 'Condensed'].map(
    (word) => `  <match target="pattern">
    <test qual="first" name="family" compare="contains"><string>${word}</string></test>
    <edit name="family" mode="append" binding="same"><string>Liberation Sans Narrow</string></edit>
  </match>`,
  ),
  ...[
    ['DejaVu Sans', 'Carlito'],
    ['DejaVu Serif', 'Liberation Serif'],
  ].map(
    ([wide, narrow]) => `  <match target="pattern">
    <test qual="not_first" name="family"><string>${wide}</string></test>
    <edit name="family" mode="prepend" binding="same"><string>${narrow}</string></edit>
  </match>`,
  ),
  `  <match target="pattern">
    <edit name="family" mode="append_last" binding="same"><string>Carlito</string><string>Liberation Sans</string><string>Arial</string></edit>
  </match>`,
].join('\n');

export interface FontConfigOptions {
  platform: NodeJS.Platform;
  home: string;
  workDir: string;
  /** More folders of fonts, such as the ones a church adds; missing folders are skipped. */
  fontDirs?: string[];
}

/**
 * The fonts LibreOffice may use. On macOS, without a screen it finds only the fonts it
 * brings, so slides fall back to other fonts and text wraps differently; this points it at
 * the system's fonts. Elsewhere the system's own font settings are kept. Both add
 * `fontDirs`, `FONT_ALIASES` and `FALLBACK_RULES`. A stand-in is used only when the font
 * itself is missing.
 */
export function fontConfig({ platform, home, workDir, fontDirs = [] }: FontConfigOptions): string {
  const dir = (path: string) => `  <dir>${escapeXml(path)}</dir>`;
  const fonts =
    platform === 'darwin'
      ? ['/System/Library/Fonts', '/Library/Fonts', `${home}/Library/Fonts`, ...fontDirs]
          .map(dir)
          .join('\n') + `\n  <cachedir>${escapeXml(join(workDir, 'font-cache'))}</cachedir>`
      : [
          '  <include ignore_missing="yes">/etc/fonts/fonts.conf</include>',
          ...fontDirs.map(dir),
        ].join('\n');
  const aliases = FONT_ALIASES.flatMap(({ families, replacements }) =>
    families.map(
      (family) =>
        `  <alias binding="same"><family>${escapeXml(family)}</family><accept>` +
        replacements.map((r) => `<family>${escapeXml(r)}</family>`).join('') +
        '</accept></alias>',
    ),
  ).join('\n');
  return `<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "fonts.dtd">
<fontconfig>
${fonts}
${aliases}
${FALLBACK_RULES}
</fontconfig>
`;
}

/** Writes `fontConfig` for LibreOffice. A `FONTCONFIG_FILE` set in the environment is used as it is. */
async function fontEnvironment(
  workDir: string,
  fontDirs: string[] = [],
): Promise<NodeJS.ProcessEnv> {
  if (process.env.FONTCONFIG_FILE) return process.env;
  const config = join(workDir, 'fonts.conf');
  await writeFile(
    config,
    fontConfig({ platform: process.platform, home: process.env.HOME ?? '', workDir, fontDirs }),
  );
  return { ...process.env, FONTCONFIG_FILE: config };
}

async function soffice(options: ConvertOptions, format: string, input: string, outDir: string) {
  const env = await fontEnvironment(options.workDir, options.fontDirs);
  await run(
    options.soffice,
    [
      '--headless',
      '--norestore',
      `-env:UserInstallation=file://${options.profileDir ?? join(options.workDir, 'profile')}`,
      '--convert-to',
      format,
      '--outdir',
      outDir,
      input,
    ],
    { env, timeout: 180_000, maxBuffer: 10 * 1024 * 1024 },
  );
  const output = join(outDir, `${basename(input, extname(input))}.${format}`);
  await readFile(output).catch(() => {
    throw new Error(`LibreOffice could not convert ${basename(input)}.`);
  });
  return output;
}

/** The size of a PDF's first page, in points. */
async function pdfPageSize(options: ConvertOptions, pdf: string) {
  const { stdout } = await run(options.ghostscript, [
    '-q',
    '-dNODISPLAY',
    '-dNOSAFER',
    '-dNOPAUSE',
    '-dBATCH',
    '-c',
    `(${pdf}) (r) file runpdfbegin 1 pdfgetpage /MediaBox pget pop == quit`,
  ]);
  const [x0, y0, x1, y1] = (stdout.match(/-?[\d.]+/g) ?? []).map(Number);
  if ([x0, y0, x1, y1].some((n) => n === undefined || Number.isNaN(n))) {
    throw new Error('Could not read the size of the PDF’s pages.');
  }
  return { width: x1! - x0!, height: y1! - y0! };
}

async function pdfText(options: ConvertOptions, pdf: string, count: number): Promise<string[][]> {
  const dir = join(options.workDir, 'text');
  await mkdir(dir, { recursive: true });
  await run(options.ghostscript, [
    '-q',
    '-dNOPAUSE',
    '-dBATCH',
    '-sDEVICE=txtwrite',
    '-o',
    join(dir, '%03d.txt'),
    pdf,
  ]);
  const pages: string[][] = [];
  for (let i = 1; i <= count; i++) {
    const text = await readFile(join(dir, `${String(i).padStart(3, '0')}.txt`), 'utf8').catch(
      () => '',
    );
    pages.push(
      text
        .split('\n')
        .map((line) => line.replace(/\s+/g, ' ').trim())
        .filter(Boolean),
    );
  }
  return pages;
}

export async function convertDeck(
  input: string,
  outDir: string,
  options: ConvertOptions,
): Promise<ConvertedDeck> {
  const extension = extname(input).toLowerCase();
  if (!DECK_EXTENSIONS.includes(extension))
    throw new Error(`${extension} files are not supported.`);
  await rm(options.workDir, { recursive: true, force: true });
  await mkdir(options.workDir, { recursive: true });
  await mkdir(outDir, { recursive: true });

  let pdf = input;
  let pages: DeckPage[] | null = null;
  let size: { width: number; height: number };
  if (extension !== '.pdf') {
    let pptx = input;
    if (!OOXML.includes(extension)) pptx = await soffice(options, 'pptx', input, options.workDir);
    const expanded = expandPptx(await readFile(pptx));
    const expandedPath = join(options.workDir, 'deck.pptx');
    await writeFile(expandedPath, expanded.pptx);
    pdf = await soffice(options, 'pdf', expandedPath, options.workDir);
    pages = expanded.pages;
    // EMU to points.
    size = { width: expanded.width / 12700, height: expanded.height / 12700 };
  } else {
    size = await pdfPageSize(options, pdf);
  }

  const fit = (width: number, height: number) =>
    Math.min((width / size.width) * 72, (height / size.height) * 72);
  const dpi = fit(options.maxWidth ?? 1920, options.maxHeight ?? 1080);
  for (const old of await readdir(outDir)) {
    if (/^(t-)?\d+\.jpg$/.test(old)) await rm(join(outDir, old));
  }
  const render = (resolution: number, quality: number, pattern: string) =>
    run(
      options.ghostscript,
      [
        '-q',
        '-dNOPAUSE',
        '-dBATCH',
        '-dSAFER',
        '-sDEVICE=jpeg',
        `-dJPEGQ=${quality}`,
        `-r${resolution.toFixed(3)}`,
        '-dTextAlphaBits=4',
        '-dGraphicsAlphaBits=4',
        '-o',
        join(outDir, pattern),
        pdf,
      ],
      { timeout: 300_000 },
    );
  await render(dpi, options.jpegQuality ?? 85, '%03d.jpg');
  // Small copies for phones, which fetch them over the venue's connection.
  await render(fit(THUMBNAIL_WIDTH, THUMBNAIL_HEIGHT), 75, 't-%03d.jpg');
  const images = (await readdir(outDir)).filter((f) => /^\d+\.jpg$/.test(f)).sort();
  if (!pages || pages.length !== images.length) {
    // A PDF, or LibreOffice laid out a different number of slides than expected.
    const text = await pdfText(options, pdf, images.length);
    pages = images.map((_, i) => ({ slide: i + 1, step: 0, text: text[i] ?? [] }));
  }
  return {
    pages: pages.map((page, i) => ({ ...page, image: images[i]!, thumbnail: `t-${images[i]!}` })),
    width: Math.round((size.width / 72) * dpi),
    height: Math.round((size.height / 72) * dpi),
  };
}

export interface DeckTools {
  soffice: string;
  ghostscript: string;
}

/** Where LibreOffice and Ghostscript are expected, unless set in the environment. */
export function deckTools(): DeckTools {
  return {
    soffice:
      process.env.WORSHIP_Q_SOFFICE ??
      (process.platform === 'darwin'
        ? '/Applications/LibreOffice.app/Contents/MacOS/soffice'
        : 'soffice'),
    ghostscript: process.env.WORSHIP_Q_GHOSTSCRIPT ?? 'gs',
  };
}

/** Whether both tools can be run, so slide decks can be converted. */
export async function deckToolsAvailable(tools: DeckTools): Promise<boolean> {
  try {
    await run(tools.ghostscript, ['--version'], { timeout: 10_000 });
    await run(tools.soffice, ['--version'], { timeout: 60_000 });
    return true;
  } catch {
    return false;
  }
}
