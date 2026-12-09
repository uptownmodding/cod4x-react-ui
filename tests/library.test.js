import assert from 'node:assert/strict';
import {appendFile, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {createElement as h, Fragment, useState} from 'react';
import {
  createFileTransport, createHudRoot, createStore, Group, MenuValue,
  Rect, Text, useStore, watchHud,
} from '../src/index.js';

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
