// Runs before each terminal command of Claude Code. It stops the few that would lose files of this
// repository's layers or break a rule of AGENTS.md. A wrong guess here must never get in the way of
// ordinary work: anything it does not understand passes.
import { execFileSync } from 'node:child_process';
import { isAbsolute, relative, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const layers = { ai: ['.claude', 'AGENTS.md'], tests: ['tests', 'package.json', 'package-lock.json', 'tsconfig.json'], benchmarks: ['benchmarks'] };
const windows = path => path.replace(/^\/([a-z])(?=\/|$)/i, '$1:');
const inside = path => { const rest = relative(root, path); return !rest.startsWith('..') && !isAbsolute(rest); };

/** New files in the folders of layers that this `git add` would put in main. */
function misplaced(folder, args) {
  const git = (...rest) => execFileSync('git', ['-C', folder, ...rest], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const everything = args.some(arg => /^(--all|-[a-zA-Z]*A[a-zA-Z]*)$/.test(arg));
  const wanted = everything ? [root] : args.filter(arg => !arg.startsWith('-')).map(windows);
  if (!wanted.length || git('branch', '--show-current').startsWith('layer/')) return [];
  return git('ls-files', '--others', '--exclude-standard', '--full-name', '--', ...wanted).split('\n')
    .filter(file => Object.values(layers).flat().some(path => file === path || file.startsWith(`${path}/`)));
}

/** Splits a script into commands, and each command into words. Text between quotes is one word. */
function commands(script) {
  const text = script
    .replace(/<<-?\s*(['"]?)(\w+)\1([^\n]*)\n[\s\S]*?\n\s*\2(?=\s|$)/g, ' $3')
    .replace(/@(['"])\r?\n[\s\S]*?\n\1@/g, ' text ');
  const all = [[]];
  let word;
  const end = () => { if (word !== undefined) all.at(-1).push(word); word = undefined; };
  for (let i = 0; i < text.length; i++) {
    const letter = text[i];
    if (letter === '"' || letter === "'") {
      const close = text.indexOf(letter, i + 1);
      word = (word ?? '') + text.slice(i + 1, close < 0 ? text.length : close);
      i = close < 0 ? text.length : close;
    } else if (/[;&|\n(){}]/.test(letter)) { end(); if (all.at(-1).length) all.push([]); }
    else if (/\s/.test(letter)) end();
    else word = (word ?? '') + letter;
  }
  end();
  return all.filter(words => words.length);
}

function judge(script, cwd) {
  let folder = cwd;
  for (const words of commands(script)) {
    const name = words[0].replace(/^.*[\\/]/, '').replace(/\.(exe|cmd)$/i, '').toLowerCase();
    let args = words.slice(1);
    if (['cd', 'pushd', 'set-location', 'push-location'].includes(name)) {
      const target = args.find(arg => !arg.startsWith('-'));
      folder = target && !/[$%~`]/.test(target) ? resolve(folder, windows(target)) : undefined;
      if (!folder) return;
      continue;
    }
    let at = folder;
    if (name === 'git') {
      while (args[0]?.startsWith('-')) {
        if (args[0] === '-C') at = /[$%~`]/.test(args[1] ?? '') ? undefined : resolve(at, windows(args[1] ?? ''));
        if (!at) break;
        args = args.slice(['-C', '-c'].includes(args[0]) ? 2 : 1);
      }
    }
    if (!at || !inside(at)) continue;
    const short = letters => args.some(arg => new RegExp(`^-[a-zA-Z]*[${letters}]`).test(arg));
    if (name === 'git' && args[0] === 'clean' && short('xX')) return ['deny', 'git clean -x deletes the files of this repository\'s layers, because Git sees them as ignored. Use git clean without -x and -X.'];
    if (name === 'git' && args[0] === 'push' && (short('f') || args.some(arg => /^(--force|--mirror|\+)/.test(arg)))) return ['deny', 'This repository never forces a push (AGENTS.md). If GitHub refused, fetch, look at what changed and talk to the owner.'];
    if (name === 'git' && args[0] === 'add' && (short('f') || args.includes('--force'))) return ['deny', 'git add -f would put files of a layer in main. For a layer: git layer add <name> <paths>. The layers skill has the details.'];
    if (name === 'git' && args[0] === 'add') {
      const files = misplaced(at, args.slice(1));
      const layer = Object.keys(layers).find(key => layers[key].some(path => files[0]?.startsWith(path)));
      if (layer) return ['deny', `This would put new files of a layer in main: ${files.slice(0, 5).join(', ')}. First: git layer add ${layer} ${layers[layer].join(' ')}`];
    }
    if ((['npm', 'pnpm', 'yarn'].includes(name) && args.includes('benchmark')) || (name === 'node' && args.some(arg => /benchmark\.ts$/.test(arg)))) return ['ask', 'Speed measurement: confirm that the machine is free now.'];
  }
}

try {
  let input = '';
  for await (const chunk of process.stdin) input += chunk;
  const { cwd, tool_input: { command } } = JSON.parse(input);
  const [permissionDecision, permissionDecisionReason] = judge(command, resolve(cwd)) ?? [];
  if (permissionDecision) console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision, permissionDecisionReason } }));
} catch { /* Not a command this file understands. */ }
