import {useGameEvent, useLatestGameEvent} from './game-events.js';
import {sceneName} from './protocol.js';

const types = new Set(['string', 'number', 'boolean', 'vector', 'null']);

/**
 * Validate incoming event payloads and infer event names and field types from a schema.
 * @template {import('@uptown/cod4-react').EventSchema} Schema
 * @param {Schema} schema
 * @returns {import('@uptown/cod4-react').TypedGameEvents<Schema>}
 */
export function defineEvents(schema) {
  const definitions = new Map();
  for (const [name, definition] of Object.entries(schema)) {
    if (!sceneName.test(name)) throw new TypeError('Invalid event schema name ' + name);
    if (definition === 'text') {
      definitions.set(name, 'text');
      continue;
    }
    const fields = Object.entries(definition ?? {});
    if (!fields.length || fields.length > 8 || fields.some(([key, type]) => !sceneName.test(key) || !types.has(type))) {
      throw new TypeError('Event ' + name + ' needs 1-8 valid fields or the text type');
    }
    definitions.set(name, fields);
  }

  const parsed = new WeakMap();
  function parse(event) {
    if (!event) return undefined;
    if (!parsed.has(event)) parsed.set(event, decode(event));
    return parsed.get(event);
  }

  function decode(event) {
    const definition = definitions.get(event.name);
    if (definition === 'text') return event.data == null && typeof event.value === 'string' ? event : undefined;
    if (!definition || !event.data) return undefined;
    const data = [];
    for (const [key, type] of definition) {
      if (!Object.hasOwn(event.data, key)) return undefined;
      const value = event.data[key];
      if (type === 'boolean') {
        if (value !== 0 && value !== 1) return undefined;
        data.push([key, value === 1]);
        continue;
      }
      const valid = type === 'vector' ? Array.isArray(value) && value.length === 3 && value.every(Number.isFinite) :
        type === 'null' ? value === null :
        type === 'number' ? Number.isFinite(value) : typeof value === 'string';
      if (!valid) return undefined;
      data.push([key, value]);
    }
    return Object.freeze({...event, data: Object.freeze(Object.fromEntries(data))});
  }

  return {
    parse,
    useEvent(name, handler, filter) {
      useGameEvent(name, event => {
        const typed = parse(event);
        if (typed) return handler(typed);
      }, filter);
    },
    useLatest(name, filter) {
      return parse(useLatestGameEvent(name, filter));
    },
    useData(name, fallback, filter) {
      return parse(useLatestGameEvent(name, filter))?.data ?? fallback;
    },
    useValue(name, fallback = '', filter) {
      return parse(useLatestGameEvent(name, filter))?.value ?? fallback;
    },
  };
}
