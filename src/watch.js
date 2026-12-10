import {randomUUID} from 'node:crypto';
import {mkdir, rm, writeFile} from 'node:fs/promises';
import {dirname, join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {context} from 'esbuild';
import {createElement} from 'react';
import {createStore} from './components.js';
import {createHudRoot} from './renderer.js';
import {createFileTransport} from './file-transport.js';
import {budget} from './protocol.js';
import {imagePlugin, sceneBundle} from './scene-assets.js';
import {watchTreeEntry, watchTreePlugin} from './watch-tree.js';
import {createGameEvents, GameEventsProvider} from './game-events.js';
import {isSceneComponent} from './scene.js';
import {typeCheckScene} from './type-check.js';

/**
 * Start a scene watcher with persistent shared state and game event subscriptions.
 * @template State
 * @param {import('@uptown/cod4-react').WatchOptions<State>} options
 * @returns {Promise<import('@uptown/cod4-react').Watcher<State>>}
 */
export async function watchHud(options) {
  const onError = options.onError ?? console.error;
  const cap = budget(options);
  const entry = resolve(options.entry);
  const check = typeCheckScene({...options, entry});
  const cache = join(dirname(entry), '.react-hud-cache');
  await mkdir(cache, {recursive: true});
  let active, state = options.store;
  let closing = false, switching = false;
  let gameHandler;
  const events = options.events ?? createGameEvents({onError});
  const transport = await createFileTransport({
    ...options, onError,
    async onGameEvent(event) {
      await events.publish(event);
      try { await options.onGameEvent?.(event); } catch (error) { onError(error); }
      if (!closing) await gameHandler?.(event, state);
    },
  });

  async function reload(result) {
    if (closing) return;
    if (result.errors.length) {
      for (const error of result.errors) onError(new Error(error.text));
      return;
    }
    const filename = join(cache, randomUUID() + '.mjs');
    let candidate;
    let latest;
    try {
      await check(result.metafile.inputs);
      if (closing) return;
      await writeFile(filename, result.outputFiles[0].contents, {flag: 'wx'});
      const app = await import(pathToFileURL(filename).href);
      if (!isSceneComponent(app.default)) throw new TypeError('Export a default React scene component');
      if (app.onGameEvent != null && typeof app.onGameEvent !== 'function') {
        throw new TypeError('onGameEvent must be a function');
      }
      if (closing) return;
      const store = state ?? createStore(app.initialState ?? app.default.initialState ?? {});
      // Isolate candidate effects and validators from the active file publisher.
      candidate = createHudRoot(frame => {
        latest = frame;
        if (active === candidate && !closing && !switching) transport.publish(frame).catch(onError);
      }, {...cap, onError: error => { if (active === candidate) onError(error); }});
      const rootEvents = {
        ...events,
        subscribe(name, handler, filter) {
          return events.subscribe(name, event => {
            if (active === candidate && !closing) return handler(event);
          }, filter);
        },
      };
      const frame = candidate.render(createElement(GameEventsProvider, {events: rootEvents},
        createElement(app.default, {store, menu: options.slots ?? {}})));
      if (!frame) throw new Error('The scene did not commit on its first render');
      switching = true;
      await transport.publish(frame);
      const previous = active;
      active = candidate;
      state = store;
      gameHandler = app.onGameEvent;
      previous?.close();
      switching = false;
      if (latest !== frame && !closing) await transport.publish(latest);
      options.onReload?.(transport.path);
    } catch (error) {
      if (candidate !== active) candidate?.close();
      onError(error);
    } finally {
      switching = false;
      await rm(filename, {force: true});
    }
  }

  let watcher;
  try {
    const directory = options.directory ?? dirname(entry);
    const assetOutput = options.assetOutput ?? join(directory, 'generated');
    const plugins = [
      watchTreePlugin(directory, [assetOutput]),
      imagePlugin({...options, entry, directory, assetOutput}),
      {name: 'publish-cod4-scene', setup: build => build.onEnd(reload)},
    ];
    watcher = await context({
      ...sceneBundle(entry, plugins),
      inject: [watchTreeEntry],
      outfile: join(cache, 'scene.mjs'),
    });
    await watcher.watch();
  } catch (error) {
    await watcher?.dispose();
    await transport.close();
    throw error;
  }

  return {
    path: transport.path,
    get store() { return state; },
    events,
    async close() {
      if (closing) return;
      closing = true;
      await watcher.dispose();
      active?.close();
      await transport.close();
    },
  };
}
