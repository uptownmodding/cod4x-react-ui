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
  const run = (...args) => spawnSync(process.execPath, [cli, ...args], {cwd: dir, encoding: 'utf8', timeout: 5000});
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
    for (let attempt = 0; !frame && attempt < 100; attempt++) {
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
