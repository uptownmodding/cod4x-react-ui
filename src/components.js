import {createContext, createElement, useContext, useSyncExternalStore} from 'react';

const Transform = createContext({x: 0, y: 0, alpha: 1});

export function useHudAnchor(anchor) {
  const parent = useContext(Transform);
  return anchor ?? parent.anchor ?? 'top-left';
}

/** Share an offset, opacity and screen anchor. @param {import('@uptown/cod4-react').LayoutProps} props */
export function Group({x = 0, y = 0, alpha = 1, anchor, children}) {
  const parent = useContext(Transform);
  return createElement(Transform.Provider, {
    value: {x: parent.x + x, y: parent.y + y, alpha: parent.alpha * alpha, anchor: anchor ?? parent.anchor},
  }, children);
}

function usePosition({x = 0, y = 0, alpha = 1, anchor, from, ...props}) {
  const group = useContext(Transform);
  return {
    ...props, x: group.x + x, y: group.y + y, alpha: group.alpha * alpha, anchor: anchor ?? group.anchor,
    from: from && {
      ...from, x: group.x + (from.x ?? x), y: group.y + (from.y ?? y),
      alpha: group.alpha * (from.alpha ?? alpha),
    },
  };
}

/** Draw a string or number in one native HUD slot. @param {import('@uptown/cod4-react').TextProps} props */
export function Text({children, value, ...props}) {
  const text = value ?? children ?? '';
  if (typeof text !== 'string' && typeof text !== 'number') {
    throw new TypeError('Text children must be a string or number');
  }
  return createElement('cod4-text', {...usePosition(props), value: String(text)});
}

/**
 * Draw a named material or an asset discovered from a local JSX image source.
 * @param {Partial<import('@uptown/cod4-react').HudProps> & {src?: string | {shader: string, width: number, height: number}, shader?: string, width?: number, height?: number, surface?: 'hud' | 'menu', fps?: number}} props
 */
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

/** Draw a tinted rectangle using the built-in white material. @param {import('@uptown/cod4-react').RectProps} props */
export function Rect(props) {
  return createElement(Image, {...props, shader: 'white'});
}

/** Bind a value and optional action to an existing menu slot. @param {import('@uptown/cod4-react').MenuValueProps} props */
export function MenuValue(props) {
  return createElement('cod4-menu-value', props);
}

/**
 * Keep shared state outside the React tree so JSX reloads can reuse it.
 * @template State
 * @param {State} initialState
 * @returns {import('@uptown/cod4-react').Store<State>}
 */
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

/**
 * Read the current store, optionally projected through a selector.
 * @template State
 * @overload
 * @param {import('@uptown/cod4-react').Store<State>} store
 * @returns {State}
 */
/**
 * @template State, Value
 * @overload
 * @param {import('@uptown/cod4-react').Store<State>} store
 * @param {(state: State) => Value} select
 * @returns {Value}
 */
export function useStore(store, select = value => value) {
  return select(useSyncExternalStore(store.subscribe, store.get));
}
