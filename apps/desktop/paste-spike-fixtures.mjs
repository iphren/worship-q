// THROWAWAY: makes the files to copy for the M0 paste spike, in the ignored target folder.
import { copyFileSync, mkdirSync, openSync, ftruncateSync, closeSync, writeFileSync } from 'node:fs';
import { dirname, join, toNamespacedPath } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, 'src-tauri', 'target', 'worship-q-paste-fixtures');
mkdirSync(join(root, 'a folder'), { recursive: true });
copyFileSync(join(here, 'src-tauri', 'icons', '128x128.png'), join(root, 'transparent image.png'));
for (const name of ['z last.txt', '诗歌 幻灯片.pptx', 'a first.pdf']) {
  writeFileSync(join(root, name), 'paste spike');
}
const big = openSync(join(root, 'big video.mp4'), 'w');
ftruncateSync(big, 300 * 1024 * 1024);
closeSync(big);
// Over 260 characters on Windows, where Explorer may refuse to open or copy it.
const long = join(root, ...Array.from({ length: 5 }, (_, i) => `${i}-${'long'.repeat(12)}`));
mkdirSync(toNamespacedPath(long), { recursive: true });
writeFileSync(toNamespacedPath(join(long, 'long path.txt')), 'paste spike');
process.stdout.write(`${root}\n`);
process.stdout.write(`Long path: ${join(long, 'long path.txt').length} characters\n`);
