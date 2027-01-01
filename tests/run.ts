import { spawn } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';

// npm test [-- <part of a test's name>]
// Tests spend their time waiting for Git, so the suite is split into parts that run at the same time.
// GITLAYER_TESTS=2/3 runs the second third of them: on GitHub, each third has its own machine.

const folder = import.meta.dirname;
const [turn = 1, share = 1] = (process.env.GITLAYER_TESTS || '1/1').split('/').map(Number);
const wanted = process.argv.slice(2).join(' ').toLowerCase();
const tests = readdirSync(folder).filter(file => file.endsWith('.test.ts')).flatMap(file =>
  [...readFileSync(join(folder, file), 'utf8').matchAll(/^(?:for \(.*\) |  )?test\((?:'((?:[^'\\]|\\.)*)'|`([^`]*)`)/gm)].map(match => {
    const name = (match[1] ?? match[2] ?? '').replace(/\\(.)/g, '$1');
    // A test in a loop has a part of its name in `${}`.
    const pattern = name.split(match[2] ? /\$\{[^}]*\}/ : /$^/).map(text => text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')).join('.*');
    return { file: join(folder, file), name, pattern };
  }),
).filter(({ name }) => name.toLowerCase().includes(wanted)).filter((_, index) => index % share === turn - 1);
if (!tests.length) { console.error(`No test has "${wanted}" in its name.`); process.exit(1); }

// A person's computer keeps two processors free; on GitHub nobody else uses the machine.
const processors = availableParallelism() - (process.env.CI ? 0 : 2);
const parts = Array.from({ length: Math.min(tests.length, 6, Math.max(1, processors)) }, (): typeof tests => []);
tests.forEach((item, index) => parts[index % parts.length]?.push(item));
const start = Date.now();
const results = await Promise.all(parts.map(part => new Promise<{ passed: number; skipped: number; missing: string[]; code: number | null; output: string }>(resolve => {
  const names = part.map(({ pattern }) => pattern).join('|');
  const child = spawn(process.execPath, ['--test', '--test-reporter=tap', `--test-name-pattern=^(?:${names})$`, ...new Set(part.map(({ file }) => file))]);
  let output = '';
  child.stdout.on('data', chunk => output += chunk);
  child.stderr.on('data', chunk => output += chunk);
  child.on('close', code => {
    const count = (what: string): number => Number(new RegExp(`^# ${what} (\\d+)$`, 'm').exec(output)?.[1] ?? 0);
    const missing = part.filter(({ pattern }) => !new RegExp(`^(?:not )?ok \\d+ - ${pattern}(?: # SKIP.*)?$`, 'm').test(output)).map(({ name }) => name);
    resolve({ passed: count('pass'), skipped: count('skipped'), missing, code, output });
  });
})));
const sum = (what: 'passed' | 'skipped'): number => results.reduce((total, result) => total + result[what], 0);
const missing = results.flatMap(result => result.missing);
const failed = results.filter(result => result.code !== 0);
for (const { output } of failed) console.error(output);
// A test that did not run is a failure too.
for (const name of missing) console.error(`Did not run: ${name}`);
console.log(`${sum('passed')} tests passed${sum('skipped') ? `, ${sum('skipped')} skipped` : ''}${failed.length || missing.length ? ', and there are failures' : ''} in ${Math.round((Date.now() - start) / 1000)} s`);
if (failed.length || missing.length) process.exitCode = 1;
