import {mkdir, open, rename, rm, stat, writeFile} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {encodeFrame, sceneName} from './protocol.js';
import {decodeGameEvent} from './game-events.js';

const eventLineLimit = 2048;
const fileIdentity = ({dev, ino}) => dev + ':' + ino;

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

/**
 * Publish native snapshots and read gameplay events from the active mod directory.
 * @param {import('@uptown/cod4-react').TransportOptions} options
 * @returns {Promise<import('@uptown/cod4-react').FileTransport>}
 */
export async function createFileTransport({gamePath, scene, onError = console.error, onGameEvent}) {
  if (!sceneName.test(scene ?? '')) throw new Error('Invalid scene name');
  const dir = join(resolve(gamePath), 'uptown-react-hud');
  await mkdir(dir, {recursive: true});
  const path = join(dir, scene + '.frame');
  const events = join(dir, scene + '.events');
  let cursor = 0;
  let identity;
  try {
    const file = await stat(events);
    cursor = file.size;
    identity = fileIdentity(file);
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

  async function dispatch(line) {
    if (line.startsWith('E|') || line.startsWith('D|')) {
      const event = decodeGameEvent(line, scene);
      if (event) await onGameEvent?.(event);
    } else {
      const event = /^([a-f0-9]{16})\|(\d{1,2})\|(\d{1,2})$/.exec(line);
      if (!event || event[1] !== revision || Number(event[3]) >= 64) return;
      await actions.get(Number(event[2]))?.({playerSlot: Number(event[3]), scene});
    }
  }

  async function poll() {
    if (reading || closed) return;
    reading = true;
    let file;
    try {
      file = await open(events);
      const info = await file.stat();
      const id = fileIdentity(info);
      if ((identity && identity !== id) || info.size < cursor) {
        cursor = 0;
        remainder = '';
      }
      identity = id;
      const data = Buffer.allocUnsafe(4096);
      const {bytesRead} = await file.read(data, 0, data.length, cursor);
      cursor += bytesRead;
      await file.close();
      file = undefined;
      const parts = data.toString('ascii', 0, bytesRead).split('\n');
      for (let index = 0; index < parts.length; index++) {
        if (closed) return;
        const part = parts[index];
        if (remainder !== null) remainder = remainder.length + part.length > eventLineLimit ? null : remainder + part;
        if (index === parts.length - 1) break;
        const line = remainder;
        remainder = '';
        if (line == null) continue;
        try { await dispatch(line.replace(/\r$/, '')); }
        catch (error) { onError(error); }
      }
    } catch (error) {
      if (error.code === 'ENOENT') {
        cursor = 0;
        identity = undefined;
        remainder = '';
      } else onError(error);
    } finally {
      reading = false;
      if (file) await file.close();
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
