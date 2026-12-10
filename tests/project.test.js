import assert from 'node:assert/strict';
import {mkdtemp, mkdir, readFile, rm, writeFile} from 'node:fs/promises';
import {spawn, spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import test from 'node:test';

const cli = fileURLToPath(new URL('../src/cli.js', import.meta.url));

test('starter project builds a menu, publishes a frame and diagnoses the server receipt', async t => {
  const dir = await mkdtemp(fileURLToPath(new URL('./.react-hud-cache-', import.meta.url)));
  const game = join(dir, 'game path');
  await mkdir(game);
  t.after(() => rm(dir, {force: true, recursive: true}));
  const run = (...args) => spawnSync(process.execPath, [cli, ...args], {cwd: dir, encoding: 'utf8', timeout: 15000});
  assert.match(run('init', '--game-path', 'missing').stderr, /directory does not exist/);
  const init = run('init', '--game-path', game);
  assert.equal(init.status, 0, init.stderr);
  assert.match(init.stdout, /\+set react_ui_scene welcome/);
  assert.match(run('init', '--game-path', game).stderr, /already exists/);
  assert.match(run('doctor').stderr, /No UI frame has been published/);

  const build = run('build-menu');
  assert.equal(build.status, 0, build.stderr);
  assert.match(build.stdout, /hype\\ui\\react_ui_welcome::init/);
  const menu = await readFile(join(dir, 'generated/ui_mp/scriptmenus/react_ui_welcome.menu'), 'utf8');
  assert.match(menu, /scriptMenuResponse "rh_1"/);
  assert.match(menu, /dvarString\("rh_welcome_0"\)/);
  const gsc = await readFile(join(dir, 'generated/hype/ui/react_ui_welcome.gsc'), 'utf8');
  assert.match(gsc, /self uptownReactAction\( response \);/);

  const controller = new AbortController();
  const watcher = spawn(process.execPath, [cli, 'watch'], {cwd: dir, signal: controller.signal});
  const exited = new Promise(resolve => watcher.once('close', resolve));
  watcher.on('error', err => {
    if (err.name !== 'AbortError') throw err;
  });
  try {
    const base = join(game, 'uptown-react-hud/welcome');
    let frame = '';
    for (let attempt = 0; !frame && attempt < 400; attempt++) {
      frame = await readFile(base + '.frame', 'utf8').catch(error => {
        if (error.code === 'ENOENT') return '';
        throw error;
      });
      if (!frame) await delay(30);
    }
    assert.match(frame, /M\|1\|1\|=Add one/);
    assert.match(run('doctor').stderr, /CoD4x has not confirmed the latest frame/);
    await writeFile(base + '.accepted', frame.split('|')[1] + '\n');
    const connected = run('doctor');
    assert.equal(connected.status, 0, connected.stderr);
    assert.match(connected.stdout, /CoD4x accepted the latest frame \(3 HUD and menu slots\)/);
  } finally {
    controller.abort();
    await exited;
  }
});

test('menu installation generates native script hooks and manifest entries idempotently', async t => {
  const dir = await mkdtemp(fileURLToPath(new URL('./.react-hud-cache-', import.meta.url)));
  t.after(() => rm(dir, {force: true, recursive: true}));
  const game = join(dir, 'runtime');
  const mod = join(dir, 'mod');
  const callbacks = join(mod, 'maps/mp/gametypes/_callbacksetup.gsc');
  const hooks = join(mod, 'events.gsc');
  const manifest = join(dir, 'mod.csv');
  await Promise.all([mkdir(game), mkdir(join(mod, 'maps/mp/gametypes'), {recursive: true})]);
  const run = (...args) => spawnSync(process.execPath, [cli, ...args], {cwd: dir, encoding: 'utf8', timeout: 15000});
  assert.equal(run('init', '--game-path', game).status, 0);
  await writeFile(callbacks, 'CodeCallback_StartGameType()\r\n{\r\n\twait .05;\r\n}\r\n');
  await writeFile(hooks, 'openRoundDesk()\n{\n\tif ( !self.allowed ) return;\n}\n\nroundStart(round)\n{\n\tif (round < 1) { return; }\n}\n');
  await writeFile(manifest, 'rawfile,events.gsc\n');
  const config = join(dir, 'cod4-react.json');
  const content = JSON.parse(await readFile(config, 'utf8'));
  content.gsc = {modSource: './mod', manifest: './mod.csv', openHook: 'events.gsc#openRoundDesk', events: [
    {name: 'round_info', hook: 'events.gsc#roundStart', fields: {round: 'round'}},
  ]};
  await writeFile(config, JSON.stringify(content));
  const args = ['build-menu', '--mod-source', mod, '--manifest', manifest];
  const first = run(...args);
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stdout, /Generated 1 game event hook/);
  const installed = await readFile(hooks, 'utf8');
  assert.match(installed, /if \( !self.allowed \) return;\n[\s\S]*self hype\\ui\\react_ui_welcome::open\(\);/);
  assert.match(installed, /uptownReactEmitData\( "welcome", "round_info", -1, "round", round \)/);
  assert.match(await readFile(callbacks, 'utf8'), /::init\(\);\r\n/);
  const previous = await readFile(manifest, 'utf8');
  assert.match(previous, /menufile,ui_mp\/scriptmenus\/react_ui_welcome.menu/);
  assert.equal(run('build-menu').status, 0);
  assert.equal(await readFile(hooks, 'utf8'), installed);
  assert.equal(await readFile(manifest, 'utf8'), previous);
  delete content.gsc.openHook;
  await writeFile(config, JSON.stringify(content));
  assert.equal(run('build-menu').status, 0);
  assert.doesNotMatch(await readFile(hooks, 'utf8'), /::open\(\);/);
});

test('TypeScript starter writes the scene, compiler configuration and editor schema', async t => {
  const dir = await mkdtemp(fileURLToPath(new URL('./.react-hud-cache-', import.meta.url)));
  t.after(() => rm(dir, {force: true, recursive: true}));
  const run = (...args) => spawnSync(process.execPath, [cli, ...args], {cwd: dir, encoding: 'utf8', timeout: 15000});
  const init = run('init', '--game-path', '.');
  assert.equal(init.status, 0, init.stderr);
  const config = JSON.parse(await readFile(join(dir, 'cod4-react.json'), 'utf8'));
  assert.equal(config.entry, './Scene.tsx');
  assert.match(config.$schema, /cod4-react\.schema\.json$/);
  assert.equal(JSON.parse(await readFile(join(dir, 'tsconfig.json'), 'utf8')).compilerOptions.strict, true);
  assert.match(await readFile(join(dir, 'Scene.tsx'), 'utf8'), /defineScene\(/);
  assert.equal(run('build-menu').status, 0);
});
