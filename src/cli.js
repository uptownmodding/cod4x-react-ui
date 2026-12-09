#!/usr/bin/env node
import {parseArgs} from 'node:util';
import {spawnSync} from 'node:child_process';
import {readFile, stat} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {buildMenu} from './menu.js';
import {assertScene, configName, embeddedImages, initProject, readProject, requireGamePath, startup} from './project.js';
import {watchHud} from './watch.js';

const help = `cod4-react init --game-path <active-server-mod-directory> [--scene welcome]
cod4-react install-server <cod4x-source-directory>
cod4-react watch [--config cod4-react.json]
cod4-react doctor [--config cod4-react.json]
cod4-react build-menu [--out generated] [--sdk <cod4-root>] [--config cod4-react.json]
cod4-react asset <image-or-frame-directory> --name <material> [--fps <frames-per-second>] [--sdk <cod4-root>] [--out generated/assets]

Existing projects can still use watch <scene.jsx> --scene <name> --game-path <directory>.`;

async function doctor(project) {
  await requireGamePath(project.gamePath);
  if (!(await stat(project.entry).catch(error => {
    if (error.code === 'ENOENT') return null;
    throw error;
  }))?.isFile()) throw new Error('React entry not found: ' + project.entry);
  console.log('Entry: ' + project.entry + '\nServer mod: ' + project.gamePath + '\nServer launch: ' + startup(project.scene, project.shaders));
  const base = join(project.gamePath, 'uptown-react-hud', project.scene);
  async function read(path) {
    try { return await readFile(path, 'ascii'); }
    catch (error) { if (error.code === 'ENOENT') return ''; throw error; }
  }
  const frame = /^RH1\|([0-9a-f]{16})\|(\d+)\n/.exec(await read(base + '.frame'));
  if (!frame) throw new Error('No UI frame has been published. Run cod4-react watch and check its output.');
  if ((await read(base + '.accepted')).trim() !== frame[1]) {
    throw new Error('CoD4x has not confirmed the latest frame. Confirm the server was rebuilt with the overlay, has a map running, and uses the mod path and launch setting above.');
  }
  console.log('CoD4x accepted the latest frame (' + frame[2] + ' HUD and menu slots).');
}

function python(script, args) {
  const runners = process.platform === 'win32' ? [['py', '-3'], ['python'], ['python3']] : [['python3'], ['python']];
  for (const [command, ...flags] of runners) {
    const result = spawnSync(command, [...flags, fileURLToPath(new URL('../' + script, import.meta.url)), ...args], {stdio: 'inherit'});
    if (result.error?.code === 'ENOENT') continue;
    if (result.error) throw result.error;
    return result.status ?? 1;
  }
  throw new Error('Install Python 3, then run this command again.');
}

async function main() {
  const {positionals, values} = parseArgs({
    allowPositionals: true,
    options: {
      'game-path': {type: 'string'},
      'hud-slots': {type: 'string'},
      'menu-slots': {type: 'string'},
      'scene': {type: 'string'},
      'config': {type: 'string', default: configName},
      'out': {type: 'string'},
      'name': {type: 'string'},
      'fps': {type: 'string'},
      'sdk': {type: 'string'},
      'help': {type: 'boolean'},
    },
  });
  if (values.help || !positionals.length) {
    console.log(help);
    return;
  }
  const [command, target, ...extra] = positionals;
  if (extra.length) throw new Error('Too many arguments. See cod4-react --help.');
  if (command === 'install-server' && target) {
    process.exitCode = python('install-react-ui.py', [resolve(target)]);
    return;
  }
  if (command === 'asset' && target && values.name) {
    const output = resolve(values.out ?? 'generated/assets');
    process.exitCode = importAsset(resolve(target), values.name, values.fps, output);
    if (values.sdk && process.exitCode === 0) process.exitCode = python('shader-compiler.py', [resolve(values.sdk), output]);
    if (!values.sdk && process.exitCode === 0) console.log('Asset sources exported. Pass --sdk on Windows for ready-to-link materials and shaders.');
    return;
  }
  if (command === 'init' && !target) {
    const scene = values.scene ?? 'welcome';
    await initProject(process.cwd(), {gamePath: values['game-path'], scene});
    console.log('Created ' + configName + ' and Scene.jsx.');
    console.log('Add ' + startup(scene) + ' before the map on your server command line.');
    console.log('Run cod4-react watch. For a clickable menu, run cod4-react build-menu.');
    return;
  }
  const file = resolve(values.config);
  if (command === 'doctor' && !target) {
    await doctor(await readProject(file, {inspect: true}));
    return;
  }
  if (command === 'build-menu' && !target) {
    const project = await readProject(file, {inspect: true});
    const output = resolve(project.directory, values.out ?? 'generated');
    const images = embeddedImages(project);
    for (const {item, file, material} of images) {
      const code = importAsset(file, material, item.fps, output);
      if (code) { process.exitCode = code; return; }
      item.shader = material;
      const {width, height} = JSON.parse(await readFile(join(output, material + '.asset.json'), 'utf8'));
      item.height ??= Math.max(16, Math.min(60, Math.round(288 * height / width)));
      item.width ??= Math.max(16, Math.min(288, Math.round(item.height * width / height)));
    }
    if (images.length && values.sdk) {
      const code = python('shader-compiler.py', [resolve(values.sdk), output]);
      if (code) { process.exitCode = code; return; }
    }
    const menu = await buildMenu(project, output);
    console.log('Wrote ' + menu.files.join(', ') + ' in ' + output);
    console.log('Include ' + menu.name + '.csv in the fastfile build and add the generated source files to the mod.');
    if (images.length) {
      console.log(values.sdk ? 'Stage generated/raw with your SDK assets and ship the generated images with your mod.' :
        'Image asset sources exported. Pass --sdk on Windows to compile and convert them automatically.');
    }
    console.log('Map init: ' + menu.script + '::init();\nOpen for a player: self ' + menu.script + '::open();');
    return;
  }
  if (command !== 'watch') throw new Error('Invalid command or missing arguments. See cod4-react --help.');
  const project = target ? {
    entry: target, gamePath: await requireGamePath(values['game-path']), scene: assertScene(values.scene),
    hudSlots: values['hud-slots'] == null ? undefined : Number(values['hud-slots']),
    menuSlots: values['menu-slots'] == null ? undefined : Number(values['menu-slots']),
  } : await readProject(file);
  const running = await watchHud({
    ...project,
    onReload: path => console.log('Published ' + path),
  });
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => running.close().catch(error => {
      console.error(error.message);
      process.exitCode = 1;
    }));
  }
}

function importAsset(file, name, fps, output) {
  const args = [file, '--name', name, '--out', output];
  if (fps != null) args.push('--fps', String(fps));
  return python('build-asset.py', args);
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
