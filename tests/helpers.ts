import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, delimiter, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/** The folder of the program under test. */
export const program = join(projectRoot, existsSync(join(projectRoot, 'bin')) ? 'bin' : 'target/release');
export const gitExe = process.env.GIT_LAYER_GIT || (process.platform === 'win32' ? 'C:/Program Files/Git/cmd/git.exe' : 'git');

/** The answer of `git layer status --json`. */
export interface GitLayerStatus { layers: LayerStatus[] }
export interface LayerStatus {
  name: string;
  active: boolean;
  selected: boolean;
  remotes: string[];
  outdated: boolean;
  interrupted: boolean;
  files: string[];
  staged: FileChange[];
  modified: FileChange[];
  conflicts: { path: string; deleted: boolean }[];
  hidden: { path: string; by: string | null; onlyStaged?: true }[];
}
export interface FileChange { status: string; path: string }

export interface FixtureCommandOptions {
  cwd?: string;
  input?: string;
  ok?: boolean;
}

export interface FixtureCommandResult {
  status: number | null;
  stdout: string;
  stderr: string;
}

export interface FixtureCommand {
  (args: string[], options: FixtureCommandOptions & { ok: false }): FixtureCommandResult;
  (args: string[], options?: FixtureCommandOptions & { ok?: true }): string;
}

export interface Fixture {
  root: string;
  env: NodeJS.ProcessEnv;
  git: FixtureCommand;
  layer: FixtureCommand;
  write(path: string, text: string): void;
  read(path: string): string;
  files(ref: string): string[];
  head(): string;
  mainIndex(): Buffer;
  cleanup(): void;
}

// Every write and removal belongs to a newly created fixture; no user repository is opened.
export function fixture(): Fixture {
  const container = mkdtempSync(join(tmpdir(), 'gitlayer-test-'));
  const token = randomUUID();
  writeFileSync(join(container, '.fixture-owner'), token);
  const root = join(container, 'repo');
  const home = join(container, 'home');
  mkdirSync(root);
  mkdirSync(home);
  mkdirSync(join(home, 'hooks'));
  writeFileSync(join(home, 'gitconfig'), '');
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (/^GIT_/i.test(key) || /^(HOME|USERPROFILE|XDG_CONFIG_HOME|PATH)$/i.test(key)) delete env[key];
  }
  Object.assign(env, {
    PATH: program + delimiter + (process.env.PATH || process.env.Path || ''),
    HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: home,
    GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(home, 'gitconfig'),
    GIT_TERMINAL_PROMPT: '0', GIT_PAGER: 'cat', GIT_EDITOR: 'false',
    GIT_LAYER_GIT: gitExe,
  });
  function git(args: string[], options: FixtureCommandOptions & { ok: false }): FixtureCommandResult;
  function git(args: string[], options?: FixtureCommandOptions & { ok?: true }): string;
  function git(args: string[], options: FixtureCommandOptions = {}): string | FixtureCommandResult {
    const result = spawnSync(gitExe, args, {
      cwd: options.cwd || root, env, input: options.input,
      encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024,
    });
    if (result.error) throw result.error;
    const output = { status: result.status, stdout: result.stdout || '', stderr: result.stderr || '' };
    if (options.ok === false) return output;
    assert.equal(result.status, 0, `git ${args.join(' ')} failed:\n${output.stdout}\n${output.stderr}`);
    return output.stdout;
  }
  function layer(args: string[], options: FixtureCommandOptions & { ok: false }): FixtureCommandResult;
  function layer(args: string[], options?: FixtureCommandOptions & { ok?: true }): string;
  function layer(args: string[], options: FixtureCommandOptions = {}): string | FixtureCommandResult {
    if (options.ok === false) return git(['layer', ...args], { ...options, ok: false });
    return git(['layer', ...args], { ...options, ok: true });
  }
  function write(path: string, text: string): void {
    const target = join(root, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, text);
  }
  const result: Fixture = {
    root, env, git,
    layer,
    write,
    read: path => readFileSync(join(root, path), 'utf8'),
    files: ref => git(['ls-tree', '-r', '--name-only', '-z', ref]).split('\0').filter(Boolean).sort(),
    head: () => git(['rev-parse', 'HEAD']).trim(),
    mainIndex: () => readFileSync(join(root, '.git', 'index')),
    cleanup() {
      assert.equal(dirname(container), resolve(tmpdir()));
      assert.equal(readFileSync(join(container, '.fixture-owner'), 'utf8'), token);
      rmSync(container, { recursive: true, force: true });
    },
  };
  git(['init', '-b', 'main']);
  for (const [key, value] of Object.entries({
    'user.name': 'GitLayer Lab', 'user.email': 'lab@example.invalid',
    'core.autocrlf': 'false', 'core.filemode': 'false',
    'core.hooksPath': join(home, 'hooks'), 'credential.helper': '', 'commit.gpgsign': 'false',
  })) git(['config', '--local', key, value]);
  write('app/base.txt', 'application baseline\n');
  git(['add', '.']);
  git(['commit', '-m', 'Application baseline']);
  return result;
}

export function inRepo(run: (f: Fixture) => void): void {
  const f = fixture();
  try { run(f); }
  catch (error) { console.error(`Fixture retained for inspection: ${f.root}`); throw error; }
  f.cleanup();
}
export function state(f: Fixture, name: string): LayerStatus {
  // The CLI serializes the typed Core status; functional assertions below check its contents.
  const { layers } = JSON.parse(f.layer(['status', '--json'])) as GitLayerStatus;
  const item = layers.find(layer => layer.name === name);
  assert.ok(item, `Layer ${name} appears in status`);
  return item;
}
export const paths = (entries: Pick<FileChange, 'path'>[]): string[] => entries.map(entry => entry.path).sort();
export function snapshot(f: Fixture) {
  return { head: f.head(), branch: f.git(['symbolic-ref', 'HEAD']).trim(), index: f.mainIndex() };
}
export function unchangedMain(f: Fixture, before: ReturnType<typeof snapshot>): void {
  assert.equal(f.head(), before.head);
  assert.equal(f.git(['symbolic-ref', 'HEAD']).trim(), before.branch);
  assert.deepEqual(f.mainIndex(), before.index, 'Layer commands preserve bytes of the main index');
}
export function seed(f: Fixture, name: string, files: Record<string, string>): void {
  f.layer(['create', name]);
  f.layer(['on', name]);
  for (const [path, text] of Object.entries(files)) f.write(path, text);
  f.layer(['add', name, ...Object.keys(files)]);
  f.layer(['commit', name, '-m', `Initial ${name} files`]);
}
