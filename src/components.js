import {createContext, createElement, useContext, useSyncExternalStore} from 'react';

const Transform = createContext({x: 0, y: 0, alpha: 1});

export function Group({x = 0, y = 0, alpha = 1, children}) {
  const parent = useContext(Transform);
  return createElement(Transform.Provider, {
    value: {x: parent.x + x, y: parent.y + y, alpha: parent.alpha * alpha},
  }, children);
}

function usePosition({x = 0, y = 0, alpha = 1, from, ...props}) {
  const group = useContext(Transform);
  return {
    ...props, x: group.x + x, y: group.y + y, alpha: group.alpha * alpha,
    from: from && {
      ...from, x: group.x + (from.x ?? x), y: group.y + (from.y ?? y),
      alpha: group.alpha * (from.alpha ?? alpha),
    },
  };
}

export function Text({children, value, ...props}) {
  const text = value ?? children ?? '';
  if (typeof text !== 'string' && typeof text !== 'number') {
    throw new TypeError('Text children must be a string or number');
  }
  return createElement('cod4-text', {...usePosition(props), value: String(text)});
}

export function Image({src, surface = 'hud', fps: _fps, ...props}) {
  const positioned = usePosition(props);
  if (surface === 'menu') return null;
  if (src == null) return createElement('cod4-image', positioned);
  if (typeof src !== 'object' || !src.shader) {
    throw new TypeError('Image src must be built by cod4-react watch. For an existing material, use shader.');
  }
  const scale = Math.min(1, 128 / Math.max(src.width, src.height));
  const width = props.width ?? Math.min(1024, Math.max(1, Math.round(props.height == null ?
    src.width * scale : props.height * src.width / src.height)));
  const height = props.height ?? Math.min(1024, Math.max(1, Math.round(width * src.height / src.width)));
  return createElement('cod4-image', {...positioned, shader: src.shader, width, height, autoSlot: true});
}

export function Rect(props) {
  return createElement(Image, {...props, shader: 'white'});
}

export function MenuValue(props) {
  return createElement('cod4-menu-value', props);
}

export function createStore(initialState) {
  let state = initialState;
  const listeners = new Set();
  return {
    get: () => state,
    set(next) {
      const value = typeof next === 'function' ? next(state) : next;
      if (Object.is(state, value)) return;
      state = value;
      for (const listener of [...listeners]) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export function useStore(store, select = value => value) {
  return select(useSyncExternalStore(store.subscribe, store.get));
}
