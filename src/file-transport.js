import {mkdir, open, rename, rm, stat, writeFile} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {encodeFrame, safeText, sceneName} from './protocol.js';

async function replace(path, contents, revision) {
  const stage = path + '.' + revision + '.tmp';
  await writeFile(stage, contents, {encoding: 'ascii', flag: 'wx'});
  try {
    for (let attempt = 0; ; attempt++) {
      try {
        await rename(stage, path);
        return;
      } catch (error) {
        if (attempt >= 7 || !['EBUSY', 'EPERM', 'EACCES'].includes(error.code)) throw error;
        await delay(25 * (attempt + 1));
      }
    }
  } finally {
    await rm(stage, {force: true});
  }
}

export async function createFileTransport({gamePath, scene, onError = console.error, onGameEvent}) {
  if (!sceneName.test(scene ?? '')) throw new Error('Invalid scene name');
  const dir = join(resolve(gamePath), 'uptown-react-hud');
  await mkdir(dir, {recursive: true});
  const path = join(dir, scene + '.frame');
  const events = join(dir, scene + '.events');
  let cursor = 0;
  try {
    cursor = (await stat(events)).size;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  let remainder = '';
  let revision, sent, actions = new Map();
  let next, writing;
  let closed = false, reading = false;

  async function flush() {
    while (next) {
      const frame = next;
      next = undefined;
      const payload = frame.lines.join('\n');
      if (payload !== sent) {
        const current = encodeFrame(frame.lines);
        await replace(path, current.contents, current.revision);
        revision = current.revision;
        sent = payload;
      }
      actions = frame.actions;
    }
  }

  async function publish(frame) {
    if (closed) throw new Error('HUD transport is closed');
    next = frame;
    while (next || writing) {
      if (!writing) writing = Promise.resolve().then(flush).finally(() => { writing = undefined; });
      await writing;
    }
  }

  function dispatch(line) {
    const game = /^E\|([a-z][a-z0-9_]{0,15})\|(-1|\d{1,2})\|=(.*)$/.exec(line);
    if (game) {
      const playerSlot = Number(game[2]);
      if (playerSlot >= 64 || !onGameEvent) return;
      Promise.resolve().then(() => onGameEvent({
        scene, name: game[1], playerSlot, value: safeText(game[3]),
      })).catch(onError);
      return;
    }
    const event = /^([a-f0-9]{16})\|(\d{1,2})\|(\d{1,2})$/.exec(line);
    if (!event || event[1] !== revision || Number(event[3]) >= 64) return;
    const action = actions.get(Number(event[2]));
    if (!action) return;
    Promise.resolve().then(() => action({playerSlot: Number(event[3]), scene})).catch(onError);
  }

  async function poll() {
    if (reading || closed) return;
    reading = true;
    let file;
    try {
      file = await open(events);
      if ((await file.stat()).size < cursor) {
        cursor = 0;
        remainder = '';
      }
      const data = Buffer.allocUnsafe(4096);
      const {bytesRead} = await file.read(data, 0, data.length, cursor);
      cursor += bytesRead;
      const lines = (remainder + data.toString('ascii', 0, bytesRead)).split('\n');
      remainder = lines.pop().slice(-128);
      for (const line of lines) dispatch(line.replace(/\r$/, ''));
    } catch (error) {
      if (error.code !== 'ENOENT') onError(error);
    } finally {
      if (file) await file.close();
      reading = false;
    }
  }

  const timer = setInterval(() => { void poll().catch(onError); }, 100);
  timer.unref();
  return {
    path,
    publish,
    async close() {
      if (closed) return;
      closed = true;
      clearInterval(timer);
      await writing;
      const empty = encodeFrame([]);
      await replace(path, empty.contents, empty.revision);
    },
  };
}
