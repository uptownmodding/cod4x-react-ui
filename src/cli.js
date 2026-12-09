#!/usr/bin/env node
import {parseArgs} from 'node:util';
import {watchHud} from './watch.js';

async function main() {
  const {positionals, values} = parseArgs({
    allowPositionals: true,
    options: {
      'game-path': {type: 'string'},
      'hud-slots': {type: 'string'},
      'menu-slots': {type: 'string'},
      'scene': {type: 'string'},
      'help': {type: 'boolean'},
    },
  });
  if (values.help || !positionals.length) {
    console.log('cod4-react watch <scene.jsx> --game-path <active-server-mod-directory> --scene <name> [--hud-slots N] [--menu-slots N]');
    return;
  }
  const [command, target, ...extra] = positionals;
  if (extra.length || !target) throw new Error('Use cod4-react --help for usage.');
  if (command !== 'watch' || !values['game-path'] || !values.scene) {
    throw new Error('Supply a command, game path and scene name. See cod4-react --help.');
  }
  const running = await watchHud({
    entry: target, gamePath: values['game-path'], scene: values.scene,
    hudSlots: values['hud-slots'] == null ? undefined : Number(values['hud-slots']),
    menuSlots: values['menu-slots'] == null ? undefined : Number(values['menu-slots']),
    onReload: path => console.log('Published ' + path),
  });
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => running.close().catch(error => {
      console.error(error.message);
      process.exitCode = 1;
    }));
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
