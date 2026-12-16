import { expect, it } from 'vitest';
import { reviewSelection } from './orderSelection';

const visible = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];

it('limits a row action to the clicked order even with other checkboxes selected', () => {
  expect(reviewSelection(visible, new Set(['a', 'b']), 'c')).toEqual([visible[2]]);
});

it('only reviews checked rows and blocks a stale or empty selection', () => {
  const selected = new Set(['a', 'c']);
  expect(reviewSelection(visible, selected)).toEqual([visible[0], visible[2]]);
  expect(reviewSelection(visible.slice(1), selected)).toEqual([]);
  expect(reviewSelection(visible, new Set())).toEqual([]);
});
