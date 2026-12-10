import {Children, createElement as h, useEffect, useState} from 'react';
import {Group, Rect, Text, useHudAnchor} from './components.js';

const panelColor = [0.035, 0.058, 0.082];
const accentColor = [0.26, 0.7, 0.94];

/** Lay out children horizontally at fixed intervals. @param {import('@uptown/cod4-react').LinearLayoutProps} props */
export function Row({step = 120, children, ...position}) {
  return h(Group, position, Children.map(children, (child, index) =>
    child == null ? null : h(Group, {x: index * step}, child)));
}

/** Lay out children vertically at fixed intervals. @param {import('@uptown/cod4-react').LinearLayoutProps} props */
export function Column({step = 24, children, ...position}) {
  return h(Group, position, Children.map(children, (child, index) =>
    child == null ? null : h(Group, {y: index * step}, child)));
}

/** Place each child in a fixed-size cell. @param {import('@uptown/cod4-react').GridProps} props */
export function Grid({columns = 2, stepX = 120, stepY = 28, children, ...position}) {
  if (!Number.isInteger(columns) || columns < 1) throw new RangeError('Grid columns must be a positive integer');
  return h(Group, position, Children.map(children, (child, index) =>
    child == null ? null : h(Group, {x: index % columns * stepX, y: Math.floor(index / columns) * stepY}, child)));
}

/** Draw a panel background and inset its children. @param {import('@uptown/cod4-react').PanelProps} props */
export function Panel({
  slot, width, height, x, y, anchor, inset = 8, color = panelColor, alpha = 0.92, sort = -1,
  accentSlot, accentColor: accent = accentColor, children, ...motion
}) {
  const aligned = useHudAnchor(anchor);
  const fromRight = aligned.endsWith('-right');
  const fromBottom = aligned.startsWith('bottom-');
  return h(Group, {x, y, anchor},
    h(Rect, {...motion, slot, width, height, color, alpha, sort}),
    accentSlot == null ? null : h(Rect, {slot: accentSlot, x: fromRight ? 3 - width : 0,
      width: 3, height, color: accent, sort: sort + 1}),
    children == null ? null : h(Group, {x: fromRight ? -inset : inset, y: fromBottom ? -inset : inset}, children),
  );
}

/** Draw one horizontal or vertical line. @param {import('@uptown/cod4-react').DividerProps} props */
export function Divider({length, thickness = 1, direction = 'horizontal', ...props}) {
  return h(Rect, {...props, width: direction === 'vertical' ? thickness : length,
    height: direction === 'vertical' ? length : thickness});
}

/** Draw a short label over a rectangle. @param {import('@uptown/cod4-react').BadgeProps} props */
export function Badge({slot, textSlot, label, width = 88, height = 22, x, y, anchor, color = panelColor,
  textColor, alpha = 1, sort = 0, scale = 1.4}) {
  const aligned = useHudAnchor(anchor);
  return h(Group, {x, y, anchor, alpha},
    h(Rect, {slot, width, height, color, sort}),
    h(Text, {slot: textSlot, x: aligned.endsWith('-right') ? -7 : 7,
      y: aligned.startsWith('bottom-') ? -3 : 3, color: textColor, sort: sort + 1, scale}, label),
  );
}

/** Put a label and value in a single HUD slot. @param {import('@uptown/cod4-react').StatProps} props */
export function Stat({label, value, separator = ' / ', ...props}) {
  return h(Text, props, label + separator + value);
}

/** Draw a track and proportional fill in two slots. @param {import('@uptown/cod4-react').ProgressBarProps} props */
export function ProgressBar({
  trackSlot, fillSlot, value, max = 100, width = 160, height = 6, x, y, anchor,
  trackColor = panelColor, color = accentColor, alpha = 1, sort = 0, animate,
}) {
  if (!Number.isFinite(value) || !Number.isFinite(max) || max <= 0) {
    throw new RangeError('ProgressBar needs a finite value and a positive max');
  }
  const fill = Math.max(0, Math.min(width, Math.round(width * value / max)));
  return h(Group, {x, y, anchor, alpha},
    h(Rect, {slot: trackSlot, width, height, color: trackColor, sort}),
    h(Rect, {slot: fillSlot, width: Math.max(1, fill), height, color, alpha: fill > 0 ? 1 : 0, sort: sort + 1, animate}),
  );
}

function clockText(seconds) {
  if (!Number.isFinite(seconds)) throw new RangeError('Timer seconds must be finite');
  const time = Math.max(0, Math.ceil(seconds));
  return Math.floor(time / 60) + ':' + String(time % 60).padStart(2, '0');
}

/** Format seconds as minutes and seconds. @param {import('@uptown/cod4-react').TimerProps} props */
export function Timer({seconds, prefix = '', ...props}) {
  return h(Text, props, prefix + clockText(seconds));
}

/** Update a display against a Unix deadline in milliseconds. @param {import('@uptown/cod4-react').CountdownProps} props */
export function Countdown({endsAt, ...props}) {
  if (!Number.isFinite(endsAt)) throw new RangeError('Countdown endsAt must be Unix milliseconds');
  const [, tick] = useState(0);
  useEffect(() => {
    let timer;
    function schedule() {
      const remaining = endsAt - Date.now();
      if (remaining <= 0) return;
      timer = setTimeout(() => {
        tick(value => value + 1);
        schedule();
      }, (remaining % 1000 || 1000) + 5);
    }
    schedule();
    return () => clearTimeout(timer);
  }, [endsAt]);
  return h(Timer, {...props, seconds: (endsAt - Date.now()) / 1000});
}

/** Draw a stack of text rows in consecutive slots. @param {import('@uptown/cod4-react').HudListProps} props */
export function HudList({startSlot, items, step = 20, x, y, anchor, ...text}) {
  return h(Column, {step, x, y, anchor}, items.map((item, index) =>
    h(Text, {...text, key: index, slot: startSlot + index}, item)));
}

/** Show a temporary message. Use a fresh id to replay it. @param {import('@uptown/cod4-react').ToastProps} props */
export function Toast({message, id = message, durationMs = 3000, from = {alpha: 0},
  animate = {fadeMs: 160, exitMs: 180}, ...props}) {
  const [expired, expire] = useState(null);
  if (!Number.isFinite(durationMs) || durationMs < 0) throw new RangeError('Toast duration must be nonnegative');
  useEffect(() => {
    if (message == null || message === '') return;
    expire(null);
    const timer = setTimeout(() => expire({id}), durationMs);
    return () => clearTimeout(timer);
  }, [message, id, durationMs]);
  if (message == null || message === '' || Object.is(expired?.id, id)) return null;
  return h(Text, {...props, from, animate}, message);
}
