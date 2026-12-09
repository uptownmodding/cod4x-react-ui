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

export async function watchHud(options) {
  const onError = options.onError ?? console.error;
  const cap = budget(options);
  const entry = resolve(options.entry);
  const cache = join(dirname(entry), '.react-hud-cache');
  await mkdir(cache, {recursive: true});
  let active, state = options.store;
  let closing = false, switching = false;
  let gameHandler;
  const transport = await createFileTransport({
    ...options, onError,
    async onGameEvent(event) {
      await options.onGameEvent?.(event);
      if (gameHandler) await gameHandler(event, state);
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
      await writeFile(filename, result.outputFiles[0].contents, {flag: 'wx'});
      const app = await import(pathToFileURL(filename).href);
      if (typeof app.default !== 'function') throw new TypeError('Export a default React scene component');
      if (app.onGameEvent != null && typeof app.onGameEvent !== 'function') {
        throw new TypeError('onGameEvent must be a function');
      }
      if (closing) return;
      const store = state ?? createStore(app.initialState ?? {});
      // Isolate candidate effects and validators from the active file publisher.
      candidate = createHudRoot(frame => {
        latest = frame;
        if (active === candidate && !closing && !switching) transport.publish(frame).catch(onError);
      }, {...cap, onError: error => { if (active === candidate) onError(error); }});
      const frame = candidate.render(createElement(app.default, {store, menu: options.slots ?? {}}));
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
    watcher = await context({
      entryPoints: [entry],
      outfile: join(cache, 'scene.mjs'),
      bundle: true,
      write: false,
      format: 'esm',
      platform: 'node',
      packages: 'external',
      jsx: 'automatic',
      logLevel: 'silent',
      plugins: [{name: 'publish-cod4-scene', setup: build => build.onEnd(reload)}],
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
    async close() {
      if (closing) return;
      closing = true;
      await watcher.dispose();
      active?.close();
      await transport.close();
    },
  };
}
