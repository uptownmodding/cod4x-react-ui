import {mkdir, readFile, stat, writeFile} from 'node:fs/promises';
import {dirname, join, relative, resolve} from 'node:path';
import {budget, safeText, sceneName} from './protocol.js';

export const configName = 'cod4-react.json';
const materialName = /^[a-z0-9_][a-z0-9_/-]{0,62}$/;

const starter = `import {defineScene, MenuButton, MenuText, Text, useStore} from '@uptown/cod4-react';

export default defineScene({initialState: {clicks: 0}, menu: ['status', 'increment']}, function Welcome({store, menu}) {
  const clicks = useStore(store, state => state.clicks);
  return (
    <>
      <Text slot={0} x={24} y={32} scale={1.6}
        from={{x: 4, alpha: 0}} animate={{moveMs: 220, fadeMs: 220}}>
        {'CoD4 React / ' + clicks + ' clicks'}
      </Text>
      <MenuText slot={menu.status} value={clicks + ' clicks'} />
      <MenuButton slot={menu.increment} label="Add one"
        onPress={() => store.set(state => ({clicks: state.clicks + 1}))} />
    </>
  );
});
`;

const tsConfig = {
  compilerOptions: {
    target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler', jsx: 'react-jsx', strict: true,
    noUncheckedIndexedAccess: true, skipLibCheck: true, noEmit: true,
  },
  include: ['**/*.ts', '**/*.tsx'],
  exclude: ['node_modules', 'generated', '.react-hud-cache'],
};

const starterMenu = {
  title: 'Welcome',
  items: [
    {id: 'status', type: 'text', label: '0 clicks'},
    {id: 'increment', type: 'button', label: 'Add one'},
  ],
};

export async function requireGamePath(path) {
  if (typeof path !== 'string' || !path.trim()) throw new Error('Set gamePath to the active server mod directory.');
  const directory = resolve(path);
  const info = await stat(directory).catch(error => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  if (!info?.isDirectory()) {
    throw new Error('Server mod directory does not exist: ' + directory + '. Use fs_homepath/fs_game.');
  }
  return directory;
}

export function assertScene(scene) {
  if (!sceneName.test(scene ?? '')) throw new Error('Scene must be 1-16 lowercase letters, digits or underscores, beginning with a letter.');
  return scene;
}

export function startup(scene, shaders = []) {
  const setting = '+set react_ui_scene ' + assertScene(scene);
  return shaders.length ? setting + ' +set react_ui_shaders ' + shaders.join(',') : setting;
}

export async function initProject(directory, {gamePath, scene = 'welcome', typescript = true}) {
  assertScene(scene);
  const game = await requireGamePath(gamePath);
  const storedPath = relative(directory, game);
  const entry = typescript ? 'Scene.tsx' : 'Scene.jsx';
  const config = {
    $schema: './node_modules/@uptown/cod4-react/cod4-react.schema.json',
    scene,
    ...(typescript ? {entry: './' + entry} : {}),
    gamePath: (storedPath || '.').replaceAll('\\', '/'),
    menu: starterMenu,
  };
  await mkdir(directory, {recursive: true});
  const file = join(directory, configName);
  await writeFile(file, JSON.stringify(config, null, 2) + '\n', {flag: 'wx'}).catch(error => {
    if (error.code === 'EEXIST') throw new Error(configName + ' already exists in this project.');
    throw error;
  });
  await writeFile(join(directory, entry), (typescript ? '' : '// @ts-check\n') + starter, {flag: 'wx'}).catch(error => {
    if (error.code !== 'EEXIST') throw error;
  });
  if (typescript) {
    await writeFile(join(directory, 'tsconfig.json'), JSON.stringify(tsConfig, null, 2) + '\n', {flag: 'wx'}).catch(error => {
      if (error.code !== 'EEXIST') throw error;
    });
  }
  return {file, entry};
}

export function menuSlots(menu, limit) {
  if (menu == null) return {};
  safeText(menu.title);
  if (!Array.isArray(menu.items) || !menu.items.length || menu.items.length > 10 ||
      menu.items.some(item => !item || typeof item !== 'object' || Array.isArray(item))) {
    throw new Error('A menu needs 1-10 items.');
  }
  const used = new Set();
  const slots = Object.create(null);
  let next = 0;
  for (const {id, type, label, shader, src, fps, width, height} of menu.items) {
    if (!sceneName.test(id ?? '') || used.has(id)) throw new Error('Each menu item needs a unique lowercase id: ' + id);
    used.add(id);
    if (type === 'image') {
      if (width != null && (!Number.isInteger(width) || width < 16 || width > 288) ||
          height != null && (!Number.isInteger(height) || height < 16 || height > 160)) {
        throw new Error('Image width must be 16-288 and height 16-160 for ' + id);
      }
      if (src != null) {
        if (shader != null || typeof src !== 'string' || !src.trim()) throw new Error('Use either src or shader for ' + id);
        if (fps != null && (!Number.isInteger(fps) || fps < 1 || fps > 60)) throw new Error('Image fps must be 1-60 for ' + id);
      } else if (typeof shader !== 'string' || !materialName.test(shader)) {
        throw new Error('Give image ' + id + ' a file src or material shader.');
      }
      continue;
    }
    if (type !== 'text' && type !== 'button') throw new Error('Menu item type must be text, button or image: ' + id);
    safeText(label);
    slots[id] = next++;
  }
  if (next > limit) throw new Error('Menu needs ' + next + ' slots, but menuSlots is ' + limit + '.');
  return slots;
}

export function embeddedImages(project) {
  if (!project.menu) return [];
  return project.menu.items.filter(item => item.type === 'image' && item.src != null).map(item => {
    const digest = createHash('sha256').update(project.scene + ':' + item.id).digest('hex').slice(0, 8);
    return {item, file: resolve(project.directory, item.src), material: 'rh_ui_' + digest};
  });
}

async function resolveEntry(directory, entry) {
  if (entry != null) {
    if (typeof entry !== 'string' || !entry.trim()) throw new Error('entry must be a scene file path.');
    return resolve(directory, entry);
  }
  for (const location of ['.', 'src']) {
    for (const name of ['Scene.jsx', 'Scene.tsx', 'Scene.js']) {
      const candidate = resolve(directory, location, name);
      const info = await stat(candidate).catch(error => {
        if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error;
      });
      if (info?.isFile()) return candidate;
    }
  }
  throw new Error('No Scene.jsx, Scene.tsx or Scene.js found in the project or its src folder.');
}

export async function readProject(file, {inspect = false} = {}) {
  const directory = dirname(file);
  let source;
  try {
    source = await readFile(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error('No ' + configName + ' found. Run cod4-react init first or pass --config.');
    throw error;
  }
  let config;
  try { config = JSON.parse(source); } catch (error) {
    throw new Error('Invalid JSON in ' + file + ': ' + error.message);
  }
  if (!config || typeof config.gamePath !== 'string' || !config.gamePath.trim()) {
    throw new Error(configName + ' needs gamePath.');
  }
  const gamePath = resolve(directory, config.gamePath);
  if (!inspect) await requireGamePath(gamePath);
  const cap = budget(config);
  const shaders = config.shaders ?? [];
  if (!Array.isArray(shaders) || shaders.length > 15 || shaders.some(shader =>
    typeof shader !== 'string' || shader === 'white' || !materialName.test(shader)) || new Set(shaders).size !== shaders.length) {
    throw new Error('shaders must list up to 15 unique HUD material names. White is built in.');
  }
  return {...cap, directory, gamePath, shaders, entry: await resolveEntry(directory, config.entry),
    scene: assertScene(config.scene), menu: config.menu, slots: menuSlots(config.menu, cap.menuSlots), gsc: config.gsc};
}
import {createHash} from 'node:crypto';
