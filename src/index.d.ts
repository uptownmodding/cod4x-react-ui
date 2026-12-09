import type {ReactNode} from 'react';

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
  playerSlot: number;
  scene: string;
}
export interface GameEvent extends Action {
  name: string;
  value: string;
}
export type ActionHandler = (event: Action) => void | Promise<void>;
export function Group(props: {x?: number; y?: number; alpha?: number; children?: ReactNode}): ReactNode;
export function Text(props: HudProps & {
  font?: Font; scale?: number; value?: string | number; children?: string | number;
}): ReactNode;
export function Image(props:
  | (HudProps & {width: number; height: number; shader: string; src?: never})
  | (Partial<HudProps> & {
    src: string; shader?: never; width?: number; height?: number; fps?: number; surface?: 'hud' | 'menu';
  })
): ReactNode;
export function Rect(props: HudProps & {width: number; height: number}): ReactNode;
export function MenuValue(props: {slot: number; value?: string; onAction?: ActionHandler}): ReactNode;

export interface Store<T> {
  get(): T;
  set(next: T | ((current: T) => T)): void;
  subscribe(listener: () => void): () => void;
}
export function createStore<T>(initialState: T): Store<T>;
export function useStore<T>(store: Store<T>): T;
export function useStore<T, R>(store: Store<T>, select: (state: T) => R): R;

export interface Limits {
  hudSlots?: number;
  menuSlots?: number;
}
export const limits: Readonly<{hudSlots: 8; menuSlots: 16; textLength: 96}>;
export interface Frame {
  lines: string[];
  actions: Map<number, ActionHandler>;
}
interface ErrorHandler {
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
  onGameEvent?: (event: GameEvent) => void | Promise<void>;
}
export interface FileTransport {
  readonly path: string;
  publish(frame: Frame): Promise<void>;
  close(): Promise<void>;
}
export function createFileTransport(options: TransportOptions): Promise<FileTransport>;
export function watchHud<T = Record<string, unknown>>(options: TransportOptions & Limits & {
  entry: string;
  directory?: string;
  assetOutput?: string;
  store?: Store<T>;
  slots?: Readonly<Record<string, number>>;
  onReload?: (framePath: string) => void;
}): Promise<{readonly path: string; readonly store?: Store<T>; close(): Promise<void>}>;
