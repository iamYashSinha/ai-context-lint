import { execFileSync } from 'node:child_process';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Allow some variation in formatting while catching a return to broad bundles.
const limits = {
  title: { files: 16, tokens: 16000 },
  description: { files: 24, tokens: 21000 },
};
const title = 'Cannot parse "Jänner" with deAT locale';
const description = title + '. date-fns parse("16. Jänner", "dd. MMMM", new Date(2026, 5, 1), {locale: deAT}) returns Invalid Date. It should resolve to January 16, 2026. German "16. Januar" with de already works and should continue to work.';
const matcher = 'src/locale/de/_lib/match/index.ts';
const entry = 'src/locale/de-AT/index.ts';
if (!process.argv[2]) throw Error('Pass the pinned date-fns source directory');
const root = resolve(process.argv[2]);
const cli = fileURLToPath(new URL('../../dist/cli.js', import.meta.url));
const target = readFileSync(join(root, matcher), 'utf8').split('\n')
  .find(line => line.includes('januar|februar'));
if (!target) throw Error('Expected the pre-fix month pattern');
const temp = mkdtempSync(join(tmpdir(), 'issue-4148-'));
try {
  for (const [name, task] of Object.entries({title, description})) {
    const output = join(temp, name + '.md');
    const report = JSON.parse(execFileSync(process.execPath, [
      cli, root, '--task', task, '--excerpts', '--json', '--output', output,
    ], {maxBuffer: 32 * 1024 * 1024}));
    const {selectedFiles, rootFiles} = report.contextCompiler;
    const {estimatedTokens, excerpts, resolution} = report.excerptBundle;
    const hit = selectedFiles.includes(entry) && selectedFiles.includes(matcher)
      && excerpts.some(e => e.path === matcher && e.source.includes(target))
      && readFileSync(output, 'utf8').includes(target);
    console.log({name, files: selectedFiles.length, estimatedTokens, resolution, hit, rootFiles});
    const limit = limits[name];
    if (!hit || selectedFiles.length > limit.files || estimatedTokens > limit.tokens) {
      console.error(`${name}: expected the original matcher and entry within ${limit.files} files and ${limit.tokens} tokens`);
      process.exitCode = 1;
    }
  }
} finally {
  rmSync(temp, {recursive:true, force:true});
}
