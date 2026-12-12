// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import App from '../web/App';
import { exportMarkdown, importMarkdown, treeSignature } from '../web/markdown';
import { groupByDay, localDay, offsetDay, placeInQueue, queueDate, validDay } from '../web/queue';
import { loadForest, saveForest, WORKSPACES_KEY } from '../web/storage';
import { parseForest, serializeForest, type Forest, type TaskNode } from '../web/tree';

const task = (title: string, children: Forest = []): TaskNode => ({ id: title, title, done: false, children });
const day = '2028-02-29';
const tomorrow = '2028-03-01';
const scheduled = (title: string, queueOrder?: number) => ({
  ...task(title), metadata: { queueDate: day, queueOrder },
});
const byDay = (forest: Forest) => groupByDay([{ forest }]).get(day)!;
const button = (label: string) => screen.getByLabelText(label);
const order = () => Array.from(document.querySelectorAll('.queue-link span:last-child'), el => el.textContent);

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('uses local calendar days, including leap days and year boundaries', () => {
  expect(localDay(new Date(2026, 0, 1, 0, 5))).toBe('2026-01-01');
  expect(offsetDay(day, 1)).toBe(tomorrow);
  expect(offsetDay('2027-01-01', -1)).toBe('2026-12-31');
  expect(validDay('2027-02-29')).toBe(false);
  expect(validDay('2026-12-12T23:00Z')).toBe(false);
});

it('schedules one branch, keeps a child’s own day, and round-trips both formats', () => {
  const child = scheduled('Slides', 1);
  const node = { ...task('Talk', [child]), tool: 'Notion', metadata: { note: 'keep' } };
  const source = { forest: [node] };
  const next = placeInQueue([{ node, source }], [], { day: tomorrow }).get(source)!;
  expect(next[0].children[0]).toEqual(child);
  expect(next[0].metadata).toEqual({ note: 'keep', queueDate: tomorrow, queueOrder: 1 });
  const markdown = exportMarkdown(next);
  expect(markdown.match(/<!--branchfold:/g)).toHaveLength(2);
  expect(treeSignature(importMarkdown(markdown))).toBe(treeSignature(next));
  expect(parseForest(serializeForest(next))).toEqual(next);
  const entry = groupByDay([{ forest: next }]).get(tomorrow)![0];
  expect(placeInQueue([entry], []).get(entry.source)).toEqual(source.forest);
});

it('inserts between equal imported ranks and preserves source order and independent positions', () => {
  const rows = byDay([scheduled('A'), scheduled('B'), scheduled('C')]);
  const changed = placeInQueue([rows[2]], rows, { day, slot: 1 }).get(rows[0].source)!;
  expect(changed.map(n => n.title)).toEqual(['A', 'B', 'C']);
  const next = byDay(importMarkdown(exportMarkdown(changed)));
  expect(next.map(n => n.node.title)).toEqual(['A', 'C', 'B']);
  expect(placeInQueue([next[1]], next, { day, slot: 2 }).size).toBe(0);
  expect(placeInQueue([next[0]], next, { day: '2028-02-30' }).size).toBe(0);
});

function openQueue(forest: Forest, other?: Forest) {
  saveForest(localStorage, forest);
  if (other) {
    saveForest(localStorage, other, 'other');
    localStorage.setItem(WORKSPACES_KEY, JSON.stringify({ active: 'main', spaces: [
      { id: 'main', name: 'Projects' }, { id: 'other', name: 'Home' },
    ] }));
  }
  render(<App />);
  fireEvent.click(button('Queue'));
  fireEvent.change(button('Jump to date'), { target: { value: day } });
}

it('schedules a selection once per branch, folds the day and removes a date without deleting tasks', () => {
  openQueue([task('Talk', [task('Slides')]), task('Room')]);
  fireEvent.click(screen.getByRole('treeitem', { name: 'Talk' }), { ctrlKey: true });
  fireEvent.click(screen.getByRole('treeitem', { name: 'Room' }), { ctrlKey: true });
  fireEvent.click(button('Schedule selection on ' + day));
  expect(order()).toEqual(['Talk', 'Room']);
  expect(loadForest(localStorage)[0].children[0].metadata).toBeUndefined();
  const date = document.querySelector('.queue-date-toggle')!;
  fireEvent.click(date);
  expect(order()).toEqual([]);
  fireEvent.click(date);
  fireEvent.click(button('Move Talk in queue'));
  expect(order()).toEqual(['Talk', 'Slides', 'Room']);
  fireEvent.click(button('Remove Talk from queue'));
  expect(order()).toEqual(['Room']);
  expect(loadForest(localStorage)[0]).toEqual(task('Talk', [task('Slides')]));
  fireEvent.click(screen.getByText('Undo'));
  expect(order()).toContain('Talk');
});

it('reorders mixed workspaces with matching IDs and supports undo and redo from either side', () => {
  const main = [scheduled('Talk', 1), scheduled('Review', 3)];
  openQueue(main, [{ ...scheduled('Shopping', 2), id: 'Talk' }]);
  expect(order()).toEqual(['Talk', 'Shopping', 'Review']);
  expect(button('Show Shopping in task tree').textContent).toBe('HomeShopping');
  fireEvent.keyDown(button('Move Shopping in queue'), { ctrlKey: true, key: 'ArrowUp' });
  expect(order()).toEqual(['Shopping', 'Talk', 'Review']);
  expect(loadForest(localStorage)).toEqual(main);
  fireEvent.click(screen.getByText('Undo'));
  expect(order()).toEqual(['Talk', 'Shopping', 'Review']);
  fireEvent.click(button('Show Shopping in task tree'));
  expect(screen.getByRole('treeitem', { selected: true }).getAttribute('aria-label')).toBe('Shopping');
  fireEvent.click(screen.getByText('Redo'));
  expect(order()).toEqual(['Shopping', 'Talk', 'Review']);
  fireEvent.click(button('Remove Talk from queue'));
  expect(order()).toEqual(['Shopping', 'Review']);
  expect(queueDate(loadForest(localStorage, 'other')[0])).toBe(day);
});

it('cancels queue drags, ignores drops outside and reschedules without changing tree structure', () => {
  openQueue([scheduled('A', 1), scheduled('B', 2)]);
  vi.stubGlobal('PointerEvent', MouseEvent);
  const handle = button('Move A in queue');
  handle.setPointerCapture = () => {};
  handle.hasPointerCapture = () => false;
  function drag(selector: string, cancel = false) {
    document.elementFromPoint = () => document.querySelector(selector);
    fireEvent.pointerDown(handle, { clientX: 20, button: 0 });
    fireEvent.pointerMove(handle, { clientX: 40 });
    if (cancel) fireEvent.keyDown(handle, { key: 'Escape' });
    fireEvent.pointerUp(handle, { clientX: 40 });
  }
  const destination = '[data-queue-day="' + tomorrow + '"]';
  drag(destination, true);
  drag('[data-row-id="B"]');
  expect(loadForest(localStorage).map(queueDate)).toEqual([day, day]);
  drag(destination);
  expect(loadForest(localStorage).map(queueDate)).toEqual([tomorrow, day]);
  expect(order()).toEqual(['B', 'A']);
});

it('protects a newer inactive workspace when a queue edit would overwrite it', () => {
  openQueue([scheduled('Slide', 1)], [scheduled('Review', 2)]);
  saveForest(localStorage, [task('Changed externally')], 'other');
  fireEvent.click(button('Remove Review from queue'));
  expect(screen.getByRole('alert').textContent).toContain('Queue change failed');
  expect(loadForest(localStorage, 'other')).toEqual([task('Changed externally')]);
});

it('shows a new assignment on a folded date and saves untitled tasks', () => {
  openQueue([scheduled('One', 1), { ...task('two'), title: '' }]);
  fireEvent.click(document.querySelector('.queue-date-toggle')!);
  fireEvent.click(screen.getAllByRole('treeitem')[1]);
  fireEvent.click(button('Schedule selection on ' + day));
  expect(order()).toEqual(['One', 'Untitled task']);
  const saved = loadForest(localStorage);
  expect(treeSignature(importMarkdown(exportMarkdown(saved)))).toBe(treeSignature(saved));
});

it('checks and reopens a queued task from another workspace without moving it or switching tabs', () => {
  const source = scheduled('One', 1);
  const other = { ...scheduled('Two', 2), id: source.id };
  openQueue([source], [other]);
  const handle = button('Move Two in queue');
  fireEvent.click(handle);
  expect(handle.getAttribute('aria-pressed')).toBe('true');
  expect(loadForest(localStorage, 'other')).toEqual([{ ...other, done: true }]);
  expect(loadForest(localStorage)).toEqual([source]);
  expect(screen.getByDisplayValue('One')).toBeTruthy();
  fireEvent.click(screen.getByText('Undo'));
  expect(loadForest(localStorage, 'other')).toEqual([other]);
  fireEvent.click(screen.getByText('Redo'));
  fireEvent.click(handle);
  expect(loadForest(localStorage, 'other')).toEqual([other]);
  expect(order()).toEqual(['One', 'Two']);
});

it('toggles branches, nested subtasks and separately scheduled descendants in the same tree', () => {
  const child = { ...scheduled('Draft', 1), metadata: { queueDate: tomorrow, queueOrder: 1 } };
  openQueue([{ ...scheduled('Talk', 1), children: [child] }]);
  const parent = button('Move Talk in queue');
  fireEvent.click(parent);
  expect(loadForest(localStorage)[0].done).toBe(false);
  fireEvent.keyDown(parent, { key: ' ' });
  expect(document.querySelectorAll('.queue-done')).toHaveLength(3);
  expect(button('Node control Draft').getAttribute('aria-pressed')).toBe('true');
  fireEvent.keyDown(parent, { key: ' ' });
  expect(document.querySelectorAll('.queue-done')).toHaveLength(2);
  fireEvent.click(button('Subtask control Draft'));
  expect(button('Move Draft in queue').getAttribute('aria-pressed')).toBe('false');
  expect(loadForest(localStorage)[0].children[0]).toEqual(child);
});
