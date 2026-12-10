import {createContext, createElement, useCallback, useContext, useEffect, useEffectEvent, useSyncExternalStore} from 'react';
import {safeText, sceneName} from './protocol.js';

const GameEvents = createContext(null);
const numberPattern = /^-?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:e[+-]?[0-9]+)?$/i;
const cacheLimit = 512;

function number(text) {
  const value = Number(text);
  if (!numberPattern.test(text) || !Number.isFinite(value)) throw new TypeError('Invalid event number');
  return value;
}

function decodeValue(encoded) {
  const tag = encoded[0], value = encoded.slice(1);
  if (tag === 'z' && !value) return null;
  if (tag === 'n') return number(value);
  if (tag === 's' && /^(?:[a-f0-9]{2}){0,96}$/.test(value)) return Buffer.from(value, 'hex').toString('utf8');
  if (tag === 'v') {
    const parts = value.split(',');
    if (parts.length === 3) return Object.freeze(parts.map(number));
  }
  throw new TypeError('Invalid event field');
}

export function decodeGameEvent(line, scene) {
  const [, name, slot, fields] = /^[ED]\|([a-z][a-z0-9_]{0,15})\|(-1|\d{1,2})\|(.*)$/.exec(line) ?? [];
  if (!name || Number(slot) >= 64) return undefined;
  const event = {scene, name, playerSlot: Number(slot), value: ''};
  if (line[0] === 'E') {
    if (!fields.startsWith('=')) return undefined;
    try { return {...event, value: safeText(fields.slice(1))}; }
    catch { return undefined; }
  }
  const entries = fields.split('|');
  if (entries.length > 8) return undefined;
  const data = new Map();
  try {
    for (const field of entries) {
      const separator = field.indexOf('=');
      const key = field.slice(0, separator);
      if (separator < 0 || !sceneName.test(key) || data.has(key)) return undefined;
      data.set(key, decodeValue(field.slice(separator + 1)));
    }
  } catch { return undefined; }
  return {...event, data: Object.freeze(Object.fromEntries(data))};
}

/**
 * Create a bounded latest-event cache and a registry for asynchronous subscribers.
 * @param {import('@uptown/cod4-react').ErrorHandler} [options]
 * @returns {import('@uptown/cod4-react').GameEvents}
 */
export function createGameEvents({onError = console.error} = {}) {
  const listeners = new Set();
  const changes = new Set();
  const latest = new Map();
  const key = (name, playerSlot) => playerSlot == null ? name : name + ':' + playerSlot;

  function remember(index, event) {
    latest.delete(index);
    latest.set(index, event);
    if (latest.size > cacheLimit) latest.delete(latest.keys().next().value);
  }

  return {
    getLatest(name, {playerSlot} = {}) {
      return latest.get(key(name, playerSlot));
    },
    subscribeChanges(callback) {
      changes.add(callback);
      return () => changes.delete(callback);
    },
    subscribe(name, callback, {playerSlot} = {}) {
      if (name !== '*' && !sceneName.test(name ?? '')) throw new TypeError('Invalid game event name');
      const listener = {name, callback, playerSlot};
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async publish(event) {
      const snapshot = Object.freeze({...event});
      remember(key(event.name), snapshot);
      remember(key(event.name, event.playerSlot), snapshot);
      for (const notify of [...changes]) {
        try { notify(); } catch (error) { onError(error); }
      }
      for (const listener of [...listeners]) {
        if (!listeners.has(listener) || (listener.name !== '*' && listener.name !== event.name) ||
            (listener.playerSlot != null && listener.playerSlot !== event.playerSlot)) continue;
        try { await listener.callback(snapshot); } catch (error) { onError(error); }
      }
    },
  };
}

/**
 * Supply an event source to a programmatic React tree.
 * @param {{events: import('@uptown/cod4-react').GameEvents, children?: import('react').ReactNode}} props
 */
export function GameEventsProvider({events, children}) {
  return createElement(GameEvents.Provider, {value: events}, children);
}

function useEvents() {
  const events = useContext(GameEvents);
  if (!events) throw new Error('Game event hooks require watchHud or a GameEventsProvider.');
  return events;
}

/**
 * Run a callback for each future event matching the name and optional player slot.
 * @param {string} name
 * @param {import('@uptown/cod4-react').GameEventHandler} callback
 * @param {import('@uptown/cod4-react').GameEventFilter} [filter]
 */
export function useGameEvent(name, callback, {playerSlot} = {}) {
  const events = useEvents();
  const dispatch = useEffectEvent(callback);
  useEffect(() => events.subscribe(name, event => dispatch(event), {playerSlot}), [events, name, playerSlot]);
}

/**
 * Read the latest cached event matching the name and optional player slot.
 * @param {string} name
 * @param {import('@uptown/cod4-react').GameEventFilter} [filter]
 */
export function useLatestGameEvent(name, {playerSlot} = {}) {
  const events = useEvents();
  const read = useCallback(() => events.getLatest(name, {playerSlot}), [events, name, playerSlot]);
  return useSyncExternalStore(events.subscribeChanges, read);
}

/**
 * Read the string value of the latest simple event.
 * @param {string} name
 * @param {string} [fallback]
 * @param {import('@uptown/cod4-react').GameEventFilter} [options]
 */
export function useGameValue(name, fallback = '', options) {
  const event = useLatestGameEvent(name, options);
  return event && event.data == null ? event.value : fallback;
}

/**
 * Read the named fields of the latest structured event.
 * @param {string} name
 * @param {import('@uptown/cod4-react').GameData} [fallback]
 * @param {import('@uptown/cod4-react').GameEventFilter} [options]
 */
export function useGameData(name, fallback, options) {
  return useLatestGameEvent(name, options)?.data ?? fallback;
}
