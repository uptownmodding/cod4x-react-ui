# TypeScript and checked JavaScript

The same React components run from `.tsx` or `.jsx`. The package exports types for props, options, stores, scene definitions, game events, and project configuration. You can use type checking during development while the watcher handles live rendering.

## Start a TypeScript project

```sh
npx cod4-react init --game-path /path/to/server-data/mods/ui_demo
npx cod4-react watch
```

The initializer creates `Scene.tsx` and a strict, no-emit `tsconfig.json`. The package brings its own TypeScript compiler and the React and Node declaration packages. `watch`, `build-menu`, and `build-assets` check TSX automatically. Type errors include file and line details, and a bad edit leaves the previous live frame visible. Existing projects can use a `Scene.tsx` entry or set `entry` in `cod4-react.json`.

## Infer the store, menu IDs, and events

```tsx
import {defineEvents, defineScene, MenuToggle, Text, useStore} from '@uptown/cod4-react';

const events = defineEvents({
  map_start: 'text',
  round_info: {number: 'number', locked: 'boolean'},
});

export default defineScene(
  {initialState: {ready: false}, menu: ['ready']},
  function RoundUi({store, menu}) {
    const round = events.useData('round_info', {number: 1, locked: false});
    const map = events.useValue('map_start', 'Loading');
    const ready = useStore(store, state => state.ready);

    events.useEvent('round_info', ({data}) => {
      if (data.locked) store.set({ready: false});
    });

    return (
      <>
        <Text slot={0}>{map + ' / Round ' + round.number}</Text>
        <MenuToggle
          slot={menu.ready}
          label="Ready"
          checked={ready}
          disabled={round.locked}
          onChange={ready => store.set({ready})}
        />
      </>
    );
  },
);
```

Declare the `ready` button row in `cod4-react.json`. `defineScene` infers the store from `initialState` and the available menu keys from its menu list. `useStore` keeps the rendered toggle in sync with the latest store value.

`defineEvents` gives you the known event names and field types and validates the game payload before delivering it. The schema supports `text` for simple string events and `string`, `number`, `boolean`, `vector`, and `null` for named fields. A GSC integer of 0 or 1 becomes a boolean in a boolean field. Use `useGameEvent` and `useLatestGameEvent` directly when the event shape varies and your component needs the raw packet.

The package also exports named types such as `PanelProps`, `SceneProps`, `GameEvent`, `GameEvents`, and `ProjectConfig`. Import them with `import type` when wrapping components or defining your own helpers.

## Use the same types in JavaScript

Run `init --javascript` to create a JSX starter with `// @ts-check`. The watcher checks the starter, and editors use the same declarations for autocomplete. `defineScene` and `defineEvents` infer the same contracts in JavaScript. Use JSDoc when writing a standalone helper or component that needs an explicit type.

```jsx
// @ts-check
import {MenuButton} from '@uptown/cod4-react';

/** @param {import('@uptown/cod4-react').MenuButtonProps} props */
export function ConfirmButton(props) {
  return <MenuButton {...props} />;
}
```

For an existing JavaScript project, put `// @ts-check` at the top of the scene to opt into automatic checking. A project-wide `tsconfig.json` can also set `checkJs` to check imported JavaScript. The package's declarations and JSDoc describe the APIs for both languages.

New projects link `cod4-react.json` to the packaged JSON schema. To add completion in an existing project, set its `$schema` to `./node_modules/@uptown/cod4-react/cod4-react.schema.json` when the configuration sits at the project root.
