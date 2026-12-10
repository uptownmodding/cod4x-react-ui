#!/usr/bin/env node
import {parseArgs} from 'node:util';
import {spawnSync} from 'node:child_process';
import {mkdir, readFile, stat, writeFile} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {buildMenu} from './menu.js';
import {integrateMenu} from './gsc-integration.js';
import {assertScene, configName, embeddedImages, initProject, readProject, requireGamePath, startup} from './project.js';
import {collectSceneImages, imageMetadata} from './scene-assets.js';
import {watchHud} from './watch.js';

const help = `cod4-react init --game-path <active-server-mod-directory> [--scene welcome] [--javascript]
cod4-react install-server <cod4x-source-directory>
cod4-react watch [--config cod4-react.json] [--out generated]
cod4-react doctor [--config cod4-react.json]
cod4-react build-menu [--out generated] [--sdk <cod4-root>] [--config cod4-react.json]
  [--mod-source <dir> --manifest <csv> --map-hook <file#function> --open-hook <file#function>]
cod4-react build-assets [--out generated] [--sdk <cod4-root>] [--config cod4-react.json]
cod4-react asset <image-or-frame-directory> --name <material> [--fps <frames-per-second>] [--sdk <cod4-root>] [--out generated/assets]

Existing projects can still use watch <scene.jsx> --scene <name> --game-path <directory>.`;

async function doctor(project) {
  await requireGamePath(project.gamePath);
  if (!(await stat(project.entry).catch(error => {
    if (error.code === 'ENOENT') return null;
    throw error;
  }))?.isFile()) throw new Error('React entry not found: ' + project.entry);
  const images = await collectSceneImages(project);
  console.log('Entry: ' + project.entry + '\nServer mod: ' + project.gamePath + '\nServer launch: ' + startup(project.scene, hudShaders(project, images)));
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
      'mod-source': {type: 'string'},
      'manifest': {type: 'string'},
      'map-hook': {type: 'string'},
      'open-hook': {type: 'string'},
      'typescript': {type: 'boolean'},
      'javascript': {type: 'boolean'},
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
    if (values.typescript && values.javascript) throw new Error('Choose TypeScript or --javascript for the starter.');
    const {entry} = await initProject(process.cwd(), {gamePath: values['game-path'], scene, typescript: !values.javascript});
    console.log('Created ' + configName + ' and ' + entry + '.');
    console.log('Add ' + startup(scene) + ' before the map on your server command line.');
    console.log('Run cod4-react watch. For a clickable menu, run cod4-react build-menu.');
    return;
  }
  const file = resolve(values.config);
  if (command === 'doctor' && !target) {
    await doctor(await readProject(file, {inspect: true}));
    return;
  }
  if ((command === 'build-menu' || command === 'build-assets') && !target) {
    const project = await readProject(file, {inspect: true});
    const output = resolve(project.directory, values.out ?? 'generated');
    const jsxImages = await collectSceneImages(project);
    const shaders = hudShaders(project, jsxImages);
    const menuImages = command === 'build-menu' ? embeddedImages(project) : [];
    const assets = new Map([...menuImages, ...jsxImages].map(image => [image.material, image]));
    for (const {file, material, fps, item} of assets.values()) {
      const code = importAsset(file, material, fps ?? item?.fps, output);
      if (code) { process.exitCode = code; return; }
    }
    if (assets.size && values.sdk) {
      const code = python('shader-compiler.py', [resolve(values.sdk), output]);
      if (code) { process.exitCode = code; return; }
    }
    if (command === 'build-assets') {
      if (!assets.size) { console.log('No Image src assets in the React scene.'); return; }
      await mkdir(output, {recursive: true});
      const manifest = join(output, 'react_ui_' + project.scene + '_assets.csv');
      await writeFile(manifest, [...assets.keys()].map(name => 'material,' + name + '\n').join(''));
      console.log('Include ' + manifest + ' in the fastfile build.');
    } else {
      await addMenuImages(project, output, menuImages, jsxImages);
      const hudMaterials = jsxImages.filter(image => image.surface === 'hud').map(image => image.material);
      const menu = await buildMenu(project, output, hudMaterials);
      const modSource = values['mod-source'] ? resolve(values['mod-source']) :
        project.gsc?.modSource && resolve(project.directory, project.gsc.modSource);
      const manifest = values.manifest ? resolve(values.manifest) :
        project.gsc?.manifest && resolve(project.directory, project.gsc.manifest);
      console.log('Wrote ' + menu.files.join(', ') + ' in ' + output);
      if (modSource) {
        const integrated = await integrateMenu({modSource, output, project, menu, manifest,
          mapHook: values['map-hook'], openHook: values['open-hook']});
        console.log('Installed the menu and generated the GSC calls in ' + integrated.entry + '.');
        if (integrated.opener) console.log('Menu open hook: ' + integrated.opener);
        if (integrated.events) console.log('Generated ' + integrated.events + ' game event hook(s).');
      } else {
        console.log('Add the generated source files to the mod. Map init: ' + menu.script + '::init();');
      }
      if (!manifest || !modSource) console.log('Include ' + menu.name + '.csv in the fastfile build.');
      if (!(modSource && (values['open-hook'] || project.gsc?.openHook))) {
        console.log('Open for a player: self ' + menu.script + '::open();');
      }
    }
    if (assets.size) {
      console.log(values.sdk ? 'Stage the generated raw directory with your SDK assets and ship the images with your mod.' :
        'Image asset sources exported. Pass --sdk on Windows to compile and convert them automatically.');
    }
    if (shaders.length) console.log('Server launch: ' + startup(project.scene, shaders));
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
    assetOutput: resolve(project.directory ?? process.cwd(), values.out ?? 'generated'),
    onReload: path => console.log('Published ' + path),
  });
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => running.close().catch(error => {
      console.error(error.message);
      process.exitCode = 1;
    }));
  }
}

function hudShaders(project, images) {
  const shaders = [...new Set([...project.shaders, ...images
    .filter(image => image.surface === 'hud').map(image => image.material)])];
  if (shaders.length > 15) throw new Error('This scene has more than 15 distinct HUD materials, the native limit.');
  return shaders;
}

async function addMenuImages(project, output, legacy, jsx) {
  const menuImages = jsx.filter(image => image.surface === 'menu');
  if (menuImages.length) project.menu ??= {title: project.scene.replaceAll('_', ' '), items: []};
  const declarations = menuImages.map((image, index) => ({
    material: image.material, item: {id: 'jsx_image_' + index, type: 'image', width: image.width, height: image.height},
  }));
  if (project.menu && project.menu.items.length + declarations.length > 10) {
    throw new Error('A menu can contain up to 10 rows, including Image declarations in JSX.');
  }
  for (const {item, material} of [...legacy, ...declarations]) {
    const {width, height} = imageMetadata(await readFile(join(output, material + '.asset.json'), 'utf8'));
    item.shader = material;
    item.height ??= Math.max(16, Math.min(60, Math.round((item.width ?? 288) * height / width)));
    item.width ??= Math.max(16, Math.min(288, Math.round(item.height * width / height)));
  }
  if (declarations.length) project.menu.items.push(...declarations.map(declaration => declaration.item));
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
