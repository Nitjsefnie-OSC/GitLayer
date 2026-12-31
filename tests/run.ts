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
  [...readFileSync(join(folder, file), 'utf8').matchAll(/^test\('((?:[^'\\]|\\.)*)'/gm)].map(match => ({ file: join(folder, file), name: (match[1] ?? '').replace(/\\(.)/g, '$1') })),
).filter(({ name }) => name.toLowerCase().includes(wanted)).filter((_, index) => index % share === turn - 1);
if (!tests.length) { console.error(`No test has "${wanted}" in its name.`); process.exit(1); }

// A person's computer keeps two processors free; on GitHub nobody else uses the machine.
const processors = availableParallelism() - (process.env.CI ? 0 : 2);
const parts = Array.from({ length: Math.min(tests.length, 6, Math.max(1, processors)) }, (): typeof tests => []);
tests.forEach((item, index) => parts[index % parts.length]?.push(item));
const start = Date.now();
const results = await Promise.all(parts.map(part => new Promise<{ passed: number; code: number | null; output: string }>(resolve => {
  const names = part.map(({ name }) => name.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')).join('|');
  const child = spawn(process.execPath, ['--test', '--test-reporter=tap', `--test-name-pattern=^(?:${names})$`, ...new Set(part.map(({ file }) => file))]);
  let output = '';
  child.stdout.on('data', chunk => output += chunk);
  child.stderr.on('data', chunk => output += chunk);
  child.on('close', code => resolve({ passed: Number(/^# pass (\d+)$/m.exec(output)?.[1] ?? 0), code, output }));
})));
const passed = results.reduce((sum, result) => sum + result.passed, 0);
// A part that ran fewer tests than it was given is a failure too.
results.forEach((result, index) => { if (result.code !== 0 || result.passed !== parts[index]?.length) console.error(result.output); });
console.log(`${passed} of ${tests.length} tests passed in ${Math.round((Date.now() - start) / 1000)} s`);
if (passed !== tests.length) process.exitCode = 1;
