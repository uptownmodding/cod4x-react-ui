import {createElement} from 'react';

const sceneTypes = new Set([Symbol.for('react.memo'), Symbol.for('react.forward_ref')]);

export function isSceneComponent(value) {
  return typeof value === 'function' || (value != null && typeof value === 'object' && sceneTypes.has(value.$$typeof));
}

/**
 * Define a scene with an inferred store type and a list of valid menu row IDs.
 * @template State
 * @template {string} Keys
 * @param {import('@uptown/cod4-react').SceneDefinition<State, Keys>} options
 * @param {import('react').ComponentType<import('@uptown/cod4-react').SceneProps<State, Keys>>} component
 * @returns {import('@uptown/cod4-react').SceneComponent<State, Keys>}
 */
export function defineScene({initialState, menu = []}, component) {
  if (!isSceneComponent(component)) throw new TypeError('defineScene needs a React component');
  function Scene(props) {
    for (const id of menu) {
      if (!Object.hasOwn(props.menu, id)) throw new Error('Missing menu row from cod4-react.json: ' + id);
    }
    return createElement(component, props);
  }
  return Object.assign(Scene, {initialState});
}
