import { expect, it } from 'vitest';
import { selectedRoots, selectionRange } from '../web/selection';
import type { Forest } from '../web/tree';
const forest: Forest = [{ id: 'a', title: 'a', done: false, children: [{ id: 'b', title: 'b', done: false, children: [] }] }, { id: 'c', title: 'c', done: false, children: [] }];
it('copies selected roots once in document order even when ancestors and descendants are selected', () => {
  expect(selectedRoots(forest, new Set(['c', 'b', 'a'])).map(n => n.id)).toEqual(['a', 'c']);
  expect(selectedRoots(forest, new Set(['c', 'b'])).map(n => n.id)).toEqual(['b', 'c']);
});
it('selects inclusive visible ranges in either direction and handles missing anchors', () => {
  const visible = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  expect([...selectionRange(visible, 'c', 'a')]).toEqual(['a', 'b', 'c']);
  expect([...selectionRange(visible, 'a', 'b')]).toEqual(['a', 'b']);
  expect([...selectionRange(visible, 'hidden', 'c')]).toEqual(['c']);
});
