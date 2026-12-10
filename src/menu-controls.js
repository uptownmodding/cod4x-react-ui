import {Fragment, createElement as h} from 'react';
import {MenuValue} from './components.js';

/** Display a string or number in a menu row. @param {import('@uptown/cod4-react').MenuTextProps} props */
export function MenuText({slot, value}) {
  return h(MenuValue, {slot, value: String(value ?? '')});
}

/** Bind a native button slot to an action. @param {import('@uptown/cod4-react').MenuButtonProps} props */
export function MenuButton({slot, label, onPress, disabled = false}) {
  return h(MenuValue, {slot, value: label, onAction: disabled ? undefined : onPress});
}

/** Display and toggle a controlled boolean. @param {import('@uptown/cod4-react').MenuToggleProps} props */
export function MenuToggle({slot, label, checked, onChange, onLabel = 'On', offLabel = 'Off', disabled = false}) {
  return h(MenuButton, {slot, label: label + ' / ' + (checked ? onLabel : offLabel),
    disabled, onPress: onChange && (event => onChange(!checked, event))});
}

/**
 * Cycle through a controlled list of options.
 * @template {string | number} Value
 * @param {import('@uptown/cod4-react').MenuSelectProps<Value>} props
 */
export function MenuSelect({slot, label, value, options, onChange, disabled = false}) {
  if (!Array.isArray(options) || !options.length) throw new TypeError('MenuSelect needs at least one option');
  const choices = options.map(choice => typeof choice === 'object' ? choice : {value: choice, label: String(choice)});
  const index = choices.findIndex(choice => Object.is(choice.value, value));
  const current = choices[index];
  const next = choices[(index + 1) % choices.length];
  return h(MenuButton, {slot, label: label + ' / ' + (current?.label ?? 'Choose'),
    disabled, onPress: onChange && (event => onChange(next.value, event))});
}

/** Adjust a value within a bounded range. @param {import('@uptown/cod4-react').MenuStepperProps} props */
export function MenuStepper({decrementSlot, valueSlot, incrementSlot, value, min = 0,
  max = 100, step = 1, onChange, decrementLabel = '-', incrementLabel = '+'}) {
  if (![value, min, max, step].every(Number.isFinite) || min > max || step <= 0) {
    throw new RangeError('MenuStepper needs finite values, min <= max and a positive step');
  }
  const current = Math.max(min, Math.min(max, value));
  return h(Fragment, null,
    h(MenuButton, {slot: decrementSlot, label: decrementLabel, disabled: current <= min,
      onPress: onChange && (event => onChange(Math.max(min, current - step), event))}),
    h(MenuText, {slot: valueSlot, value: current}),
    h(MenuButton, {slot: incrementSlot, label: incrementLabel, disabled: current >= max,
      onPress: onChange && (event => onChange(Math.min(max, current + step), event))}),
  );
}

/**
 * Bind native button rows to an active tab.
 * @template {string | number} Id
 * @param {import('@uptown/cod4-react').MenuTabsProps<Id>} props
 */
export function MenuTabs({tabs, active, onChange}) {
  return h(Fragment, null, tabs.map(({slot, id, label}) =>
    h(MenuButton, {key: id, slot, label: id === active ? '[' + label + ']' : label,
      disabled: id === active, onPress: onChange && (event => onChange(id, event))})));
}

/** Bind previous, next and status rows for a paged menu. @param {import('@uptown/cod4-react').MenuPagerProps} props */
export function MenuPager({previousSlot, statusSlot, nextSlot, page, pages, onChange}) {
  if (!Number.isInteger(page) || !Number.isInteger(pages) || page < 1 || page > pages) {
    throw new RangeError('MenuPager page must be between 1 and pages');
  }
  return h(Fragment, null,
    h(MenuButton, {slot: previousSlot, label: 'Previous', disabled: page === 1,
      onPress: onChange && (event => onChange(page - 1, event))}),
    h(MenuText, {slot: statusSlot, value: page + ' / ' + pages}),
    h(MenuButton, {slot: nextSlot, label: 'Next', disabled: page === pages,
      onPress: onChange && (event => onChange(page + 1, event))}),
  );
}

/** Bind a list of choices to consecutive button slots. @param {import('@uptown/cod4-react').MenuListProps} props */
export function MenuList({items, startSlot, onSelect}) {
  return h(Fragment, null, items.map((item, index) => {
    const row = typeof item === 'string' ? {id: item, label: item} : item;
    return h(MenuButton, {key: index, slot: startSlot + index, label: row.label, disabled: row.disabled,
      onPress: onSelect && (event => onSelect(row.id, event))});
  }));
}
