import type {ComponentType, ReactNode} from 'react';

export type Anchor =
  | 'top-left' | 'top-center' | 'top-right'
  | 'middle-left' | 'middle-center' | 'middle-right'
  | 'bottom-left' | 'bottom-center' | 'bottom-right';
export type Font = 'default' | 'bigfixed' | 'smallfixed' | 'objective';
export interface Motion {
  moveMs?: number;
  fadeMs?: number;
  resizeMs?: number;
  exitMs?: number;
}
export interface Initial {
  x?: number;
  y?: number;
  alpha?: number;
  width?: number;
  height?: number;
}
export interface HudProps {
  slot: number;
  x?: number;
  y?: number;
  anchor?: Anchor;
  color?: readonly [number, number, number];
  alpha?: number;
  sort?: number;
  animate?: Motion;
  from?: Initial;
}
export interface Action {
  /** Connection index on the current dedicated server. */
  playerSlot: number;
  scene: string;
}
export type GameVector = readonly [number, number, number];
export type GameField = string | number | GameVector | null;
export type GameData = Readonly<Record<string, GameField>>;
export interface GameEvent extends Action {
  name: string;
  /** Text from uptownReactEmit. Empty on an event with named fields. */
  value: string;
  data?: GameData;
}
export type ActionHandler = (event: Action) => void | Promise<void>;
export type GameEventHandler = (event: GameEvent) => void | Promise<void>;
export interface GameEventFilter { playerSlot?: number }
export interface GameEvents {
  getLatest(name: string, filter?: GameEventFilter): GameEvent | undefined;
  subscribeChanges(listener: () => void): () => void;
  subscribe(name: string, listener: GameEventHandler, filter?: GameEventFilter): () => void;
  publish(event: GameEvent): Promise<void>;
}
/** Create a shared event source for React hooks and Node subscribers. */
export function createGameEvents(options?: ErrorHandler): GameEvents;
export function GameEventsProvider(props: {events: GameEvents; children?: ReactNode}): ReactNode;
/** Subscribe to future events. Use "*" for every name or playerSlot for an exact scope. */
export function useGameEvent(name: string, handler: GameEventHandler, filter?: GameEventFilter): void;
/** Read the most recent event without waiting for another packet. */
export function useLatestGameEvent(name: string, filter?: GameEventFilter): GameEvent | undefined;
export function useGameValue(name: string, fallback?: string, filter?: GameEventFilter): string;
export function useGameData(name: string, fallback: GameData, filter?: GameEventFilter): GameData;
export function useGameData(name: string, fallback?: undefined, filter?: GameEventFilter): GameData | undefined;
export type EventFieldType = 'string' | 'number' | 'boolean' | 'vector' | 'null';
export type EventDefinition = 'text' | Readonly<Record<string, EventFieldType>>;
export type EventSchema = Readonly<Record<string, EventDefinition>>;
export type EventName<S extends EventSchema> = keyof S & string;
export type TextEventName<S extends EventSchema> = {
  [K in EventName<S>]: S[K] extends 'text' ? K : never
}[EventName<S>];
export type DataEventName<S extends EventSchema> = Exclude<EventName<S>, TextEventName<S>>;
type EventFieldValue = {string: string; number: number; boolean: boolean; vector: GameVector; null: null};
export type EventDataFor<D extends EventDefinition> = D extends Readonly<Record<string, EventFieldType>>
  ? {readonly [K in keyof D]: EventFieldValue[D[K]]} : never;
export type TypedGameEvent<S extends EventSchema, N extends EventName<S> = EventName<S>> = {
  [K in N]: Omit<GameEvent, 'name' | 'data'> & {name: K} & (S[K] extends 'text'
    ? {readonly data?: never} : {readonly data: EventDataFor<S[K]>})
}[N];
export interface TypedGameEvents<S extends EventSchema> {
  parse<N extends EventName<S>>(event: GameEvent & {name: N}): TypedGameEvent<S, N> | undefined;
  parse(event: GameEvent): TypedGameEvent<S> | undefined;
  useEvent<N extends EventName<S>>(name: N, handler: (event: TypedGameEvent<S, N>) => void | Promise<void>, filter?: GameEventFilter): void;
  useLatest<N extends EventName<S>>(name: N, filter?: GameEventFilter): TypedGameEvent<S, N> | undefined;
  useData<N extends DataEventName<S>>(name: N, fallback: EventDataFor<S[N]>, filter?: GameEventFilter): EventDataFor<S[N]>;
  useData<N extends DataEventName<S>>(name: N, fallback?: undefined, filter?: GameEventFilter): EventDataFor<S[N]> | undefined;
  useValue<N extends TextEventName<S>>(name: N, fallback?: string, filter?: GameEventFilter): string;
}
/**
 * Infer React event names and payload types from a runtime-validated contract.
 * @example
 * const events = defineEvents({ round_info: { number: 'number', ready: 'boolean' } });
 * const round = events.useData('round_info', { number: 1, ready: false });
 */
export function defineEvents<const S extends EventSchema>(schema: S): TypedGameEvents<S>;

export interface LayoutProps {x?: number; y?: number; alpha?: number; anchor?: Anchor; children?: ReactNode}
/** Place children together with an inherited offset, anchor and opacity. Uses no slot. */
export function Group(props: LayoutProps): ReactNode;
export interface TextProps extends HudProps {
  font?: Font; scale?: number; value?: string | number; children?: string | number;
}
export function Text(props: TextProps): ReactNode;
export type ImageProps =
  | (HudProps & {width: number; height: number; shader: string; src?: never})
  | (Partial<HudProps> & {
    src: string; shader?: never; width?: number; height?: number; fps?: number; surface?: 'hud' | 'menu';
  });
/** Draw a shipped shader or a local JPEG, PNG, GIF or other supported image. */
export function Image(props: ImageProps): ReactNode;
export interface RectProps extends HudProps {width: number; height: number}
export function Rect(props: RectProps): ReactNode;
export interface MenuValueProps {slot: number; value?: string; onAction?: ActionHandler}
export function MenuValue(props: MenuValueProps): ReactNode;
export interface LinearLayoutProps extends LayoutProps {step?: number}
export function Row(props: LinearLayoutProps): ReactNode;
export function Column(props: LinearLayoutProps): ReactNode;
export interface GridProps extends LayoutProps {columns?: number; stepX?: number; stepY?: number}
export function Grid(props: GridProps): ReactNode;
export interface PanelProps extends HudProps {
  width: number; height: number; inset?: number; accentSlot?: number;
  accentColor?: readonly [number, number, number]; children?: ReactNode;
}
export function Panel(props: PanelProps): ReactNode;
export interface DividerProps extends HudProps {
  length: number; thickness?: number; direction?: 'horizontal' | 'vertical';
}
export function Divider(props: DividerProps): ReactNode;
export interface BadgeProps extends Omit<HudProps, 'from' | 'animate'> {
  textSlot: number; label: string | number; width?: number; height?: number;
  textColor?: readonly [number, number, number]; scale?: number;
}
export function Badge(props: BadgeProps): ReactNode;
export interface TextStyle extends HudProps {font?: Font; scale?: number}
export interface StatProps extends TextStyle {label: string; value: string | number; separator?: string}
export function Stat(props: StatProps): ReactNode;
export interface ProgressBarProps extends Omit<HudProps, 'slot' | 'from'> {
  trackSlot: number; fillSlot: number; value: number; max?: number; width?: number; height?: number;
  trackColor?: readonly [number, number, number];
}
export function ProgressBar(props: ProgressBarProps): ReactNode;
export interface TimerProps extends TextStyle {seconds: number; prefix?: string}
export function Timer(props: TimerProps): ReactNode;
export interface CountdownProps extends TextStyle {endsAt: number; prefix?: string}
export function Countdown(props: CountdownProps): ReactNode;
export interface HudListProps extends Omit<TextStyle, 'slot'> {
  startSlot: number; items: readonly (string | number)[]; step?: number;
}
export function HudList(props: HudListProps): ReactNode;
export interface ToastProps extends TextStyle {
  message: string | number | null | undefined; id?: string | number; durationMs?: number;
}
export function Toast(props: ToastProps): ReactNode;

export type MenuChange<T> = (value: T, event: Action) => void | Promise<void>;
export interface MenuLabel {slot: number; label: string; disabled?: boolean}
export interface MenuTextProps {slot: number; value: string | number | null | undefined}
export function MenuText(props: MenuTextProps): ReactNode;
export interface MenuButtonProps extends MenuLabel {onPress?: ActionHandler}
export function MenuButton(props: MenuButtonProps): ReactNode;
export interface MenuToggleProps extends MenuLabel {
  checked: boolean; onChange?: MenuChange<boolean>; onLabel?: string; offLabel?: string;
}
export function MenuToggle(props: MenuToggleProps): ReactNode;
export interface MenuSelectProps<T extends string | number> extends MenuLabel {
  value: T; options: readonly (T | {value: T; label: string})[];
  onChange?: MenuChange<T>;
}
export function MenuSelect<T extends string | number>(props: MenuSelectProps<T>): ReactNode;
export interface MenuStepperProps {
  decrementSlot: number; valueSlot: number; incrementSlot: number;
  value: number; min?: number; max?: number; step?: number;
  decrementLabel?: string; incrementLabel?: string; onChange?: MenuChange<number>;
}
export function MenuStepper(props: MenuStepperProps): ReactNode;
export interface MenuTabsProps<T extends string | number> {
  tabs: readonly {slot: number; id: T; label: string}[]; active: T; onChange?: MenuChange<T>;
}
export function MenuTabs<T extends string | number>(props: MenuTabsProps<T>): ReactNode;
export interface MenuPagerProps {
  previousSlot: number; statusSlot: number; nextSlot: number;
  page: number; pages: number; onChange?: MenuChange<number>;
}
export function MenuPager(props: MenuPagerProps): ReactNode;
export interface MenuListProps {
  startSlot: number; items: readonly (string | {id: string; label: string; disabled?: boolean})[];
  onSelect?: MenuChange<string>;
}
export function MenuList(props: MenuListProps): ReactNode;

export interface Store<T> {
  get(): T;
  set(next: T | ((current: T) => T)): void;
  subscribe(listener: () => void): () => void;
}
export function createStore<T>(initialState: T): Store<T>;
export function useStore<T>(store: Store<T>): T;
export function useStore<T, R>(store: Store<T>, select: (state: T) => R): R;

export interface SceneProps<State, Keys extends string = string> {
  store: Store<State>;
  menu: Readonly<Record<Keys, number>>;
}
export interface SceneDefinition<State, Keys extends string = string> {
  initialState: State;
  menu?: readonly Keys[];
}
export interface SceneComponent<State, Keys extends string = string> {
  (props: SceneProps<State, Keys>): ReactNode;
  readonly initialState: State;
}
/** Infer the store state and valid menu row keys for a scene component. */
export function defineScene<State, const Keys extends string = string>(
  options: SceneDefinition<State, Keys>, component: ComponentType<SceneProps<State, Keys>>,
): SceneComponent<State, Keys>;

export interface Limits {
  hudSlots?: number;
  menuSlots?: number;
}
export const limits: Readonly<{hudSlots: 8; menuSlots: 16; textLength: 96}>;
export interface Frame {
  lines: string[];
  actions: Map<number, ActionHandler>;
}
export interface ErrorHandler {
  onError?: (error: unknown) => void;
}
export interface HudRoot {
  render(node: ReactNode): Frame | undefined;
  close(): void;
}
export function createHudRoot(onFrame: (frame: Frame) => void, options?: Limits & ErrorHandler): HudRoot;
export interface TransportOptions extends ErrorHandler {
  gamePath: string;
  scene: string;
  onGameEvent?: GameEventHandler;
}
export interface FileTransport {
  readonly path: string;
  publish(frame: Frame): Promise<void>;
  close(): Promise<void>;
}
export function createFileTransport(options: TransportOptions): Promise<FileTransport>;
export interface WatchOptions<State = Record<string, unknown>> extends TransportOptions, Limits {
  entry: string;
  directory?: string;
  assetOutput?: string;
  store?: Store<State>;
  slots?: Readonly<Record<string, number>>;
  events?: GameEvents;
  onReload?: (framePath: string) => void;
}
export interface Watcher<State = Record<string, unknown>> {
  readonly path: string;
  readonly store?: Store<State>;
  readonly events: GameEvents;
  close(): Promise<void>;
}
export function watchHud<State = Record<string, unknown>>(options: WatchOptions<State>): Promise<Watcher<State>>;

export type MenuItem = {id: string; type: 'text' | 'button'; label: string} | ({
  id: string; type: 'image'; width?: number; height?: number;
} & ({shader: string; src?: never; fps?: never} | {src: string; shader?: never; fps?: number}));
export interface MenuConfig {title: string; items: readonly MenuItem[]}
export interface GscEventHook {
  name: string;
  hook: string;
  phase?: 'entry' | 'exit';
  scope?: 'scene' | 'player';
  fields: Readonly<Record<string, string>>;
}
export interface GscIntegrationConfig {
  modSource?: string;
  manifest?: string;
  mapHook?: string;
  openHook?: string;
  events?: readonly GscEventHook[];
}
export interface ProjectConfig extends Limits {
  $schema?: string;
  scene: string;
  gamePath: string;
  entry?: string;
  shaders?: readonly string[];
  menu?: MenuConfig;
  gsc?: GscIntegrationConfig;
}
