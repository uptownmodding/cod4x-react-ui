import {randomBytes} from 'node:crypto';

export const limits = Object.freeze({hudSlots: 8, menuSlots: 16, textLength: 96});
export const sceneName = /^[a-z][a-z0-9_]{0,15}$/;
const shaderName = /^[a-z0-9_][a-z0-9_/-]{0,62}$/;
const anchors = new Set([
  'top-left', 'top-center', 'top-right',
  'middle-left', 'middle-center', 'middle-right',
  'bottom-left', 'bottom-center', 'bottom-right',
]);
const fonts = new Set(['default', 'bigfixed', 'smallfixed', 'objective']);

function number(value, name, min, max, integer = false) {
  if (!Number.isFinite(value) || value < min || value > max ||
      (integer && !Number.isInteger(value))) {
    throw new RangeError(name + ' must be ' + (integer ? 'an integer' : 'a number') +
      ' from ' + min + ' to ' + max);
  }
  return Number(value.toFixed(4));
}

function choice(value, name, allowed) {
  if (!allowed.has(value)) throw new TypeError('Unsupported ' + name + ' ' + value);
  return value;
}

// Both HUD text and menu dvars travel through the stock engine's string paths.
export function safeText(value) {
  if (typeof value !== 'string' || value.length > limits.textLength ||
      /[^\x20-\x7e]|["\\|;]/.test(value)) {
    throw new TypeError('UI text must be at most 96 printable ASCII characters and exclude ", \\, | and ;');
  }
  return value;
}

export function budget(options = {}) {
  return {
    hudSlots: number(options.hudSlots ?? 4, 'hudSlots', 0, limits.hudSlots, true),
    menuSlots: number(options.menuSlots ?? 8, 'menuSlots', 0, limits.menuSlots, true),
  };
}

export function encodeNode({type, props}, cap) {
  const menu = type === 'cod4-menu-value';
  const slot = number(props.slot, 'slot', 0, (menu ? cap.menuSlots : cap.hudSlots) - 1, true);
  if (menu) {
    if (props.onAction != null && typeof props.onAction !== 'function') {
      throw new TypeError('onAction must be a function');
    }
    return {
      menu, slot, action: props.onAction,
      line: ['M', slot, props.onAction ? 1 : 0, '=' + safeText(props.value ?? '')].join('|'),
    };
  }

  const image = type === 'cod4-image';
  if (!image && type !== 'cod4-text') throw new TypeError('Unsupported CoD4 element ' + type);
  const {x = 0, y = 0, alpha = 1, sort = 0, color = [1, 1, 1]} = props;
  const {moveMs = 0, fadeMs = 0, resizeMs = 0, exitMs = 0} = props.animate ?? {};
  const from = props.from ?? {};
  const position = (value, name) => number(value, name, -1920, 1920);
  const opacity = value => number(value, 'alpha', 0, 1);
  const dimension = (value, name) => number(value, name, 1, 1024, true);
  const duration = value => number(value, 'animation duration', 0, 10000, true);
  if (!Array.isArray(color) || color.length !== 3) throw new TypeError('color requires three channels');
  let value, width = 1, height = 1, font = 'default', scale = 1.4;
  if (image) {
    value = props.shader;
    if (typeof value !== 'string' || !shaderName.test(value)) throw new TypeError('Invalid shader name');
    width = dimension(props.width, 'width');
    height = dimension(props.height, 'height');
  } else {
    value = safeText(props.value ?? '');
    font = choice(props.font ?? 'default', 'font', fonts);
    scale = number(props.scale ?? 1.4, 'font scale', 1.4, 4.6);
  }
  const line = [
    image ? 'I' : 'T', slot, position(x, 'x'), position(y, 'y'),
    choice(props.anchor ?? 'top-left', 'anchor', anchors),
    ...color.map(channel => number(channel, 'color channel', 0, 1)),
    opacity(alpha), number(sort, 'sort', -1024, 1024, true),
    duration(moveMs), duration(fadeMs), duration(resizeMs), duration(exitMs),
    position(from.x ?? x, 'from.x'), position(from.y ?? y, 'from.y'),
    opacity(from.alpha ?? alpha), width, height,
    dimension(from.width ?? width, 'from.width'), dimension(from.height ?? height, 'from.height'),
    scale, font, '=' + value,
  ].join('|');
  return {menu, slot, line};
}

export function snapshot(nodes, cap, previousSlots) {
  const lines = new Map();
  const actions = new Map();
  const auto = nodes.filter(node => node.type === 'cod4-image' && node.props.autoSlot && node.props.slot == null);
  const occupied = new Set(nodes
    .filter(node => node.type !== 'cod4-menu-value' && node.props.slot != null)
    .map(node => node.props.slot));
  const picked = new Map();
  for (const node of auto) {
    const previous = previousSlots.get(node);
    if (previous == null || occupied.has(previous)) continue;
    picked.set(node, previous);
    occupied.add(previous);
  }
  for (const node of auto) {
    if (picked.has(node)) continue;
    let slot = 0;
    while (occupied.has(slot)) slot++;
    if (slot >= cap.hudSlots) throw new RangeError('No free HUD slot for Image. Check the project HUD budget.');
    picked.set(node, slot);
    occupied.add(slot);
  }
  for (const node of nodes) {
    const entry = encodeNode(picked.has(node) ? {...node, props: {...node.props, slot: picked.get(node)}} : node, cap);
    const key = (entry.menu ? 'menu ' : 'HUD ') + entry.slot;
    if (lines.has(key)) throw new Error('Duplicate ' + key + ' slot');
    lines.set(key, entry.line);
    if (entry.action) actions.set(entry.slot, entry.action);
  }
  for (const [node, slot] of picked) previousSlots.set(node, slot);
  return {
    lines: [...lines].sort(([a], [b]) => a.localeCompare(b)).map(([, value]) => value),
    actions,
  };
}

export function encodeFrame(lines) {
  const revision = randomBytes(8).toString('hex');
  return {revision, contents: ['RH1|' + revision + '|' + lines.length, ...lines, 'END|' + revision, ''].join('\n')};
}
