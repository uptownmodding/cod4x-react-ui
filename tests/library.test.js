import assert from 'node:assert/strict';
import {appendFile, mkdir, mkdtemp, readFile, rename, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {createElement as h, Fragment, useState} from 'react';
import {
  Badge, createFileTransport, createHudRoot, createStore, defineEvents, Grid, Group, MenuPager, MenuSelect, MenuValue,
  Panel, ProgressBar, Rect, Text, Timer, useStore, watchHud,
} from '../src/index.js';
import {collectSceneImages} from '../src/scene-assets.js';

async function waitFor(fn, timeout = 5000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const result = await fn();
    if (result) return result;
    await delay(30);
  }
  assert.fail('Timed out waiting for the expected UI frame');
}

test('React hooks, global state, relative layout and motion reconcile into bounded slots', async t => {
  const frames = [];
  const store = createStore({hits: 3});
  const root = createHudRoot(frame => frames.push(frame));
  t.after(() => root.close());
  let setOpen;
  function Hud() {
    const count = useStore(store, state => state.hits);
    const [open, update] = useState(true);
    setOpen = update;
    return h(Group, {x: 10, alpha: 0.5},
      h(Rect, {slot: 0, width: 100, height: 20}),
      open && h(Text, {
        slot: 1, x: 3, from: {x: 5, alpha: 0},
        animate: {moveMs: 100, fadeMs: 180, exitMs: 220},
      }, count),
    );
  }
  root.render(h(Hud));
  const text = frames.at(-1).lines[1].split('|');
  assert.equal(text[2], '13');
  assert.equal(text[8], '0.5');
  assert.deepEqual(text.slice(10, 17), ['100', '180', '0', '220', '15', '0', '0']);
  store.set({hits: 8});
  await waitFor(() => frames.at(-1).lines.at(-1).endsWith('=8'));
  setOpen(false);
  await waitFor(() => frames.at(-1).lines.length === 1);
});

test('duplicate slots, excess budget and unsafe strings leave the last good frame active', t => {
  const published = [];
  const root = createHudRoot(frame => published.push(frame), {hudSlots: 1});
  t.after(() => root.close());
  root.render(h(Text, {slot: 0}, 'Stable'));
  assert.throws(() => root.render(h(Fragment, null,
    h(Text, {slot: 0}, 'One'), h(Text, {slot: 0}, 'Two'),
  )), /Duplicate HUD 0/);
  assert.throws(() => root.render(h(Text, {slot: 1}, 'Overflow')), /slot must/);
  assert.throws(() => root.render(h(Text, {slot: 0}, '"')), /printable ASCII/);
  assert.equal(published.length, 1);
  root.render(h(Text, {slot: 0}, 'Recovered'));
  assert.equal(published.length, 2);
});

test('file writes are atomic, changes are coalesced and menu actions are revision-bound', async t => {
  const path = await mkdtemp(join(tmpdir(), 'cod4-react-files-'));
  const pushed = [];
  const transport = await createFileTransport({gamePath: path, scene: 'probe', onGameEvent: event => pushed.push(event)});
  t.after(async () => {
    await transport.close();
    await rm(path, {force: true, recursive: true});
  });
  const actions = [];
  const root = createHudRoot(() => {});
  t.after(() => root.close());
  const panel = value => h(MenuValue, {slot: 0, value, onAction: event => actions.push(event)});
  await transport.publish(root.render(panel('First')));
  const old = (await readFile(transport.path, 'ascii')).split('|')[1];
  await Promise.all(['Next', 'Final'].map(value => transport.publish(root.render(panel(value)))));
  const current = await readFile(transport.path, 'ascii');
  const revision = current.split('|')[1];
  assert.match(current, /\nM\|0\|1\|=Final\n/);
  assert.ok(current.endsWith('\nEND|' + revision + '\n'));
  assert.notEqual(revision, old);
  await appendFile(join(path, 'uptown-react-hud', 'probe.events'),
    old + '|0|2\n' + revision + '|0|3\n' + revision + '|0|64\nE|round|-1|=4\n');
  await waitFor(() => actions.length && pushed.length);
  assert.deepEqual(actions, [{playerSlot: 3, scene: 'probe'}]);
  assert.deepEqual(pushed, [{playerSlot: -1, scene: 'probe', name: 'round', value: '4'}]);
});

test('JSX hot reload retains shared state and recovers after a bad edit', async t => {
  // An entry inside the package can resolve its public self-import and React.
  const path = await mkdtemp(fileURLToPath(new URL('./.react-hud-cache-', import.meta.url)));
  const entry = join(path, 'scene.jsx');
  const errors = [];
  const source = prefix => "import {Text,useStore} from '@uptown/cod4-react';\n" +
    "export const initialState={count:2};\n" +
    "export function onGameEvent(event, store){ if (event.name==='round') store.set({count:Number(event.value)}); }\n" +
    "export default function Hud({store}) { const count=useStore(store,s=>s.count);" +
    'return <Text slot={0}>{"' + prefix + '" + count}</Text>; }\n';
  await writeFile(entry, source('Original '));
  const watcher = await watchHud({entry, gamePath: path, scene: 'reload', onError: error => errors.push(error)});
  t.after(async () => {
    await watcher.close();
    await rm(path, {force: true, recursive: true});
  });
  const read = async () => {
    try { return await readFile(watcher.path, 'ascii'); }
    catch (error) { if (error.code === 'ENOENT') return ''; throw error; }
  };
  await waitFor(async () => (await read()).includes('=Original 2'));
  await appendFile(join(path, 'uptown-react-hud', 'reload.events'), 'E|round|-1|=9\n');
  await waitFor(async () => (await read()).includes('=Original 9'));
  await writeFile(entry, 'export default !!!');
  await waitFor(() => errors.length);
  assert.ok((await read()).includes('=Original 9'));
  await writeFile(entry, source('Reloaded '));
  await waitFor(async () => (await read()).includes('=Reloaded 9'));
});

test('Image src resolves relative to its component and watch detects new and unimported files', async t => {
  const directory = await mkdtemp(fileURLToPath(new URL('./.react-hud-cache-', import.meta.url)));
  const entry = join(directory, 'Scene.jsx');
  const assetOutput = join(directory, 'generated');
  const widgets = join(directory, 'widgets');
  const gamePath = join(directory, 'runtime');
  await Promise.all([mkdir(assetOutput), mkdir(widgets)]);
  await writeFile(entry, "import Art from './widgets/Art.jsx'; export default () => <Art />;");
  await writeFile(join(widgets, 'Art.jsx'), `
    import {Image as Art, Text} from '@uptown/cod4-react';
    import * as UI from '@uptown/cod4-react';
    export default () => <>
      <Art src="./pulse.gif" />
      <Text slot={0}>Ready</Text>
      <UI.Image src="./pulse.gif" surface="menu" />
    </>;
  `);
  const options = {entry, directory, assetOutput, gamePath, scene: 'media'};
  const images = await collectSceneImages(options);
  assert.deepEqual(images.map(image => image.surface), ['hud', 'menu']);
  assert.equal(images[0].file, join(widgets, 'pulse.gif'));
  assert.equal(images[0].material, images[1].material);
  await writeFile(join(assetOutput, images[0].material + '.asset.json'), '{"width":300,"height":150}');
  const errors = [];
  let reloads = 0;
  const watcher = await watchHud({...options, onReload: () => reloads++, onError: error => errors.push(error)});
  t.after(async () => {
    await watcher.close();
    await rm(directory, {force: true, recursive: true});
  });
  await waitFor(() => reloads === 1);
  const lines = (await readFile(watcher.path, 'ascii')).split('\n');
  assert.ok(lines.some(line => line.startsWith('T|0|') && line.endsWith('=Ready')));
  const image = lines.find(line => line.startsWith('I|1|')).split('|');
  assert.deepEqual(image.slice(17, 19), ['128', '64']);
  assert.equal(image.at(-1), '=' + images[0].material);
  assert.equal(lines.filter(line => line.startsWith('I|')).length, 1);
  const unimported = join(widgets, 'unimported.tsx');
  await writeFile(unimported, 'export const value = 1;');
  await waitFor(() => reloads >= 2);
  const previous = reloads;
  await writeFile(unimported, 'export const value = 2;');
  await waitFor(() => reloads > previous);
  assert.deepEqual(errors, []);
});

test('the event stream serializes async handlers and keeps long typed events across reads and rotation', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'cod4-react-events-'));
  const order = [];
  const errors = [];
  const transport = await createFileTransport({
    gamePath: directory, scene: 'typed', onError: error => errors.push(error.message),
    async onGameEvent(event) {
      if (event.name === 'first') await delay(40);
      if (event.name === 'bad') throw new Error('handler failed');
      order.push(event);
    },
  });
  t.after(async () => {
    await transport.close();
    await rm(directory, {force: true, recursive: true});
  });
  const events = transport.path.replace(/\.frame$/, '.events');
  const fullValue = 'x'.repeat(92) + '"|;\\';
  const encoded = Buffer.from(fullValue).toString('hex');
  await writeFile(events, 'x'.repeat(4000) + '\nE|first|-1|=A\nE|bad|-1|=B\n' +
    'D|details|5|round=n4|origin=v1,2.5,3|mode=s' + encoded + '|missing=z\n' +
    'D|invalid|5|round=n4|round=n5\n');
  await waitFor(() => order.length === 2);
  assert.deepEqual(order.map(event => event.name), ['first', 'details']);
  assert.deepEqual(order[1].data, {round: 4, origin: [1, 2.5, 3], mode: fullValue, missing: null});
  assert.deepEqual(errors, ['handler failed']);
  await rename(events, events + '.old');
  await writeFile(events, 'x'.repeat(5000) + '\nE|rotated|-1|=C\n');
  await waitFor(() => order.length === 3);
  assert.equal(order.at(-1).name, 'rotated');
});

test('typed event contracts validate fields and safely convert GSC booleans', () => {
  const events = defineEvents({phase: 'text', round: {number: 'number', ready: 'boolean', spawn: 'vector'}});
  const round = {name: 'round', scene: 'welcome', playerSlot: -1, value: ''};
  assert.deepEqual(events.parse({...round, data: {number: 3, ready: 1, spawn: [1, 2, 3], discarded: 'x'}})?.data,
    {number: 3, ready: true, spawn: [1, 2, 3]});
  assert.equal(events.parse({...round, data: {number: '3', ready: 1, spawn: [1, 2, 3]}}), undefined);
  assert.equal(events.parse({...round, data: {number: 3, ready: 2, spawn: [1, 2, 3]}}), undefined);
  assert.equal(events.parse({...round, name: 'phase', value: 'warmup'})?.value, 'warmup');
});

test('game event hooks keep typed state during reload and filter effects by player slot', async t => {
  const directory = await mkdtemp(fileURLToPath(new URL('./.react-hud-cache-', import.meta.url)));
  const entry = join(directory, 'Scene.jsx');
  const errors = [];
  const source = prefix => `
    import {Text,useGameData,useGameEvent,useGameValue,useStore} from '@uptown/cod4-react';
    export const initialState = {calls:0};
    export default function Scene({store}) {
      const data = useGameData('round_info', {round:0}, {playerSlot:7});
      const map = useGameValue('map_start', 'pending');
      const calls = useStore(store, state => state.calls);
      useGameEvent('round_info', () => store.set(state => ({calls:state.calls+1})), {playerSlot:7});
      return <Text slot={0}>{${JSON.stringify(prefix)} + map + '/' + data.round + '/' + calls}</Text>;
    }`;
  await writeFile(entry, source('before/'));
  const watcher = await watchHud({entry, gamePath: directory, scene: 'hooks', onError: err => errors.push(err)});
  t.after(async () => {
    await watcher.close();
    await rm(directory, {force: true, recursive: true});
  });
  const events = watcher.path.replace(/\.frame$/, '.events');
  const ready = expected => waitFor(async () => (await readFile(watcher.path, 'ascii').catch(error => {
    if (error.code === 'ENOENT') return '';
    throw error;
  })).includes(expected));
  await ready('=before/pending/0/0');
  await appendFile(events, 'E|map_start|-1|=mp_crash\nD|round_info|2|round=n99\nD|round_info|7|round=n4\n');
  await ready('=before/mp_crash/4/1');
  await writeFile(entry, source('after/'));
  await ready('=after/mp_crash/4/1');
  await appendFile(events, 'D|round_info|7|round=n5\n');
  await ready('=after/mp_crash/5/2');
  assert.equal(watcher.events.getLatest('round_info', {playerSlot: 2}).data.round, 99);
  assert.deepEqual(errors, []);
});

test('composed HUD widgets use native slots and menu controls enforce their bounds', async t => {
  const root = createHudRoot(() => {}, {hudSlots: 8});
  t.after(() => root.close());
  const selected = [];
  const frame = root.render(h(Fragment, null,
    h(Grid, {columns: 2, stepX: 100, x: -200, anchor: 'top-right'},
      h(Panel, {slot: 0, width: 94, height: 30, accentSlot: 1},
        h(Timer, {slot: 2, seconds: 61}, null)),
      h(Badge, {slot: 3, textSlot: 4, label: 'Ready'})),
    h(ProgressBar, {trackSlot: 5, fillSlot: 6, width: 100, value: 25, max: 50}),
    h(MenuPager, {previousSlot: 0, statusSlot: 1, nextSlot: 2, page: 1, pages: 2,
      onChange: page => selected.push(page)}),
    h(MenuSelect, {slot: 3, label: 'Mode', value: 'A', options: ['A', 'B'],
      onChange: value => selected.push(value)}),
  ));
  assert.ok(frame.lines.some(line => line.startsWith('T|2|-208|8|top-right|') && line.endsWith('=1:01')));
  assert.ok(frame.lines.some(line => line.startsWith('I|3|-100|0|top-right|')));
  assert.equal(frame.lines.find(line => line.startsWith('I|6|')).split('|')[17], '50');
  assert.ok(!frame.actions.has(0));
  await frame.actions.get(2)({scene: 'test', playerSlot: 1});
  await frame.actions.get(3)({scene: 'test', playerSlot: 1});
  assert.deepEqual(selected, [2, 'B']);
});

test('watch checks TSX automatically and retains the visible frame after a type error', async t => {
  const directory = await mkdtemp(fileURLToPath(new URL('./.react-hud-cache-types-', import.meta.url)));
  const entry = join(directory, 'Scene.tsx');
  const source = value => "import {Text} from '@uptown/cod4-react';\n" +
    'const count: number = ' + value + ';\n' +
    'export default function Scene() { return <Text slot={0}>{count}</Text>; }\n';
  await writeFile(entry, source(4));
  const errors = [];
  const watcher = await watchHud({entry, gamePath: directory, scene: 'types', onError: error => errors.push(error.message)});
  t.after(async () => {
    await watcher.close();
    await rm(directory, {force: true, recursive: true});
  });
  const read = async () => {
    try { return await readFile(watcher.path, 'ascii'); }
    catch (error) { if (error.code === 'ENOENT') return ''; throw error; }
  };
  await waitFor(async () => (await read()).includes('=4'), 12000);
  await writeFile(entry, source('"bad"'));
  await waitFor(() => errors.some(error => error.includes('TS2322')), 12000);
  assert.ok((await read()).includes('=4'));
  await writeFile(entry, source(5));
  await waitFor(async () => (await read()).includes('=5'), 12000);
});
