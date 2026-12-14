// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import App from '../web/App';
import userEvent from '@testing-library/user-event';
import { STORAGE_KEY } from '../web/storage';
import { serializeForest, type Forest } from '../web/tree';
import { TREE_CLIPBOARD_TYPE } from '../web/clipboard';
const forest: Forest = [{ id: 'root', title: 'Root', done: false, tool: 'VSCode', children: [{ id: 'child', title: 'Child', done: true, children: [] }] }];
function data() {
  const values = new Map<string, string>();
  return { setData: (type: string, value: string) => values.set(type, value), getData: (type: string) => values.get(type) ?? '' };
}
beforeEach(() => localStorage.clear());
afterEach(cleanup);

for (const host of [false, true]) it(`defers cutting until paste and undoes the complete move in ${host ? 'VS Code' : 'browser'} mode`, () => {
  const onChange = vi.fn(), onSave = vi.fn();
  const nodes = [...forest, { id: 'target', title: 'Target', done: false, children: [] }];
  localStorage.setItem(STORAGE_KEY, serializeForest(nodes));
  render(<App {...(host ? { document: { initialForest: nodes, onChange, onExport: vi.fn(), onSave, status: '', toolbar: null } } : {})} />);
  const clipboardData = data();
  const root = screen.getByRole('treeitem', { name: 'Root' });
  fireEvent.click(root);
  fireEvent.cut(root, { clipboardData });
  expect(clipboardData.getData('text/plain')).toContain('- [x] Child');
  expect(screen.getAllByRole('treeitem')).toHaveLength(3);
  expect(root.classList.contains('pre-cut')).toBe(true);
  expect(onChange).not.toHaveBeenCalled();
  expect(localStorage.getItem(STORAGE_KEY)).toBe(serializeForest(nodes));
  // Invalid destinations preserve both source and pending state.
  fireEvent.paste(root, { clipboardData });
  expect(root.classList.contains('pre-cut')).toBe(true);
  fireEvent.click(screen.getByRole('treeitem', { name: 'Target' }));
  fireEvent.paste(document.activeElement!, { clipboardData });
  expect(screen.getAllByRole('treeitem').map(el => el.getAttribute('aria-label'))).toEqual(['Target', 'Root', 'Child']);
  expect(screen.getByRole('treeitem', { name: 'Root' }).getAttribute('data-row-id')).toBe('root');
  expect(document.querySelector('.pre-cut')).toBeNull();
  fireEvent.keyDown(document.activeElement!, { key: 'z', ctrlKey: true });
  expect(screen.getAllByRole('treeitem').map(el => el.getAttribute('aria-label'))).toEqual(['Root', 'Child', 'Target']);
  fireEvent.keyDown(document.activeElement!, { key: 'z', ctrlKey: true, shiftKey: true });
  expect(screen.getAllByRole('treeitem')[0].getAttribute('aria-label')).toBe('Target');
  if (host) { expect(onChange).toHaveBeenCalledTimes(3); expect(onSave).not.toHaveBeenCalled(); }
});

it('preserves native text clipboard, protects failed cuts, and reports invalid paste without editing', () => {
  localStorage.setItem(STORAGE_KEY, serializeForest(forest));
  render(<App />);
  const root = screen.getByRole('treeitem', { name: 'Root' });
  const clipboardData = data();
  expect(fireEvent.cut(screen.getAllByRole('textbox')[0], { clipboardData })).toBe(true);
  expect(clipboardData.getData(TREE_CLIPBOARD_TYPE)).toBe('');
  fireEvent.cut(root, { clipboardData: { ...clipboardData, setData: () => { throw new Error('Clipboard blocked'); } } });
  expect(screen.getAllByRole('treeitem')).toHaveLength(2);
  expect(screen.getByRole('status').textContent).toContain('Clipboard blocked');
  fireEvent.paste(root, { clipboardData });
  expect(screen.getByRole('status').textContent).toContain('no checklist tasks');
  expect(localStorage.getItem(STORAGE_KEY)).toBe(serializeForest(forest));
});

it('opens the first project and folds later projects regardless of completion', () => {
  const nodes: Forest = [{ ...forest[0], done: true }, { id: 'mixed', title: 'Mixed', done: true, children: [{ id: 'todo', title: 'Todo', done: false, children: [] }] }];
  localStorage.setItem(STORAGE_KEY, serializeForest(nodes));
  render(<App />);
  expect(screen.getByRole('treeitem', { name: 'Root' }).getAttribute('aria-expanded')).toBe('true');
  expect(screen.getByRole('treeitem', { name: 'Child' })).toBeTruthy();
  expect(screen.getByRole('treeitem', { name: 'Mixed' }).getAttribute('aria-expanded')).toBe('false');
  expect(screen.queryByRole('treeitem', { name: 'Todo' })).toBeNull();
  expect(screen.getByRole('treeitem', { selected: true }).getAttribute('aria-label')).toBe('Root');
  expect(localStorage.getItem(STORAGE_KEY)).toBe(serializeForest(nodes));
});

for (const mode of ['replace', 'append']) it(`folds completed branches on ${mode} import and restores the prior view with undo`, async () => {
  localStorage.setItem(STORAGE_KEY, serializeForest(forest));
  const user = userEvent.setup();
  render(<App />);
  await user.click(screen.getByRole('button', { name: 'Settings' }));
  await user.selectOptions(screen.getByRole('combobox', { name: 'Import mode' }), mode);
  const incoming = [{ ...forest[0], id: 'incoming', title: 'Imported', done: true }];
  const file = new File([serializeForest(incoming)], 'tasks.json', { type: 'application/json' });
  Object.defineProperty(file, 'text', { value: async () => serializeForest(incoming) });
  await user.upload(screen.getByLabelText('JSON backup'), file);
  await user.click(await screen.findByRole('button', { name: mode === 'append' ? 'Append tasks' : 'Replace tree' }));
  expect(screen.getByRole('treeitem', { name: 'Imported' }).getAttribute('aria-expanded')).toBe('false');
  await user.click(screen.getByRole('button', { name: 'Undo' }));
  expect(screen.queryByRole('treeitem', { name: 'Imported' })).toBeNull();
  expect(screen.getByRole('treeitem', { name: 'Root' }).getAttribute('aria-expanded')).toBe('true');
});

it('handles body-targeted clipboard events only when an outline control has focus', () => {
  localStorage.setItem(STORAGE_KEY, serializeForest(forest));
  render(<App />);
  const clipboardData = data();
  expect(fireEvent.copy(document.body, { clipboardData })).toBe(true);
  act(() => screen.getByRole('treeitem', { name: 'Root' }).focus());
  fireEvent.copy(document.body, { clipboardData });
  expect(clipboardData.getData('text/plain')).toContain('Root');
  fireEvent.paste(document.body, { clipboardData });
  expect(screen.getAllByRole('treeitem')).toHaveLength(4);
});

it('supports Ctrl toggles and anchored Shift ranges, copies without duplicate descendants, and restores selection on undo', () => {
  const nodes: Forest = [...forest, { id: 'second', title: 'Second', done: false, children: [] }, { id: 'third', title: 'Third', done: false, children: [] }];
  localStorage.setItem(STORAGE_KEY, serializeForest(nodes));
  render(<App />);
  const root = screen.getByRole('treeitem', { name: 'Root' });
  fireEvent.click(root);
  fireEvent.click(screen.getByRole('treeitem', { name: 'Third' }), { ctrlKey: true });
  expect(screen.getAllByRole('treeitem', { selected: true }).map(el => el.getAttribute('aria-label'))).toEqual(['Root', 'Third']);
  fireEvent.click(screen.getByRole('treeitem', { name: 'Second' }), { shiftKey: true });
  expect(screen.getAllByRole('treeitem', { selected: true }).map(el => el.getAttribute('aria-label'))).toEqual(['Root', 'Child', 'Second']);
  const clipboardData = data();
  fireEvent.copy(document.activeElement!, { clipboardData });
  expect(JSON.parse(clipboardData.getData(TREE_CLIPBOARD_TYPE)).nodes.map((node: { title: string }) => node.title)).toEqual(['Root', 'Second']);
  fireEvent.paste(document.activeElement!, { clipboardData });
  expect(screen.getAllByRole('treeitem', { selected: true })).toHaveLength(2);
  fireEvent.keyDown(document.activeElement!, { key: 'z', ctrlKey: true });
  expect(screen.getAllByRole('treeitem', { selected: true }).map(el => el.getAttribute('aria-label'))).toEqual(['Root', 'Child', 'Second']);
});

it('cancels pre-cut with Escape, undo, or copy without modifying the tree', () => {
  localStorage.setItem(STORAGE_KEY, serializeForest(forest));
  render(<App />);
  const root = screen.getByRole('treeitem', { name: 'Root' });
  fireEvent.click(root);
  const clipboardData = data();
  for (const key of ['Escape', 'z', 'copy']) {
    fireEvent.cut(root, { clipboardData });
    expect(root.classList.contains('pre-cut')).toBe(true);
    if (key === 'copy') fireEvent.copy(root, { clipboardData });
    else fireEvent.keyDown(root, { key, ctrlKey: key === 'z' });
    expect(document.querySelector('.pre-cut')).toBeNull();
    expect(localStorage.getItem(STORAGE_KEY)).toBe(serializeForest(forest));
  }
});

it('moves disjoint selections as a group and keeps Ctrl-click on titles in navigation', () => {
  const nodes = [...forest, { id: 'b', title: 'B', done: false, children: [] }, { id: 'c', title: 'C', done: false, children: [] }];
  localStorage.setItem(STORAGE_KEY, serializeForest(nodes));
  render(<App />);
  fireEvent.click(screen.getByRole('treeitem', { name: 'Root' }));
  fireEvent.click(screen.getByDisplayValue('B'), { ctrlKey: true });
  expect((screen.getByDisplayValue('B') as HTMLInputElement).readOnly).toBe(true);
  const clipboardData = data();
  fireEvent.cut(document.activeElement!, { clipboardData });
  fireEvent.click(screen.getByRole('treeitem', { name: 'C' }));
  fireEvent.paste(document.activeElement!, { clipboardData });
  expect(screen.getAllByRole('treeitem').map(el => el.getAttribute('data-row-id'))).toEqual(['c', 'root', 'child', 'b']);
  expect(screen.getAllByRole('treeitem', { selected: true })).toHaveLength(2);
});

it('completes a pending move when the browser retains only matching plain Markdown', () => {
  const nodes = [...forest, { id: 'target', title: 'Target', done: false, children: [] }];
  localStorage.setItem(STORAGE_KEY, serializeForest(nodes));
  render(<App />);
  fireEvent.click(screen.getByRole('treeitem', { name: 'Root' }));
  const clipboardData = data();
  fireEvent.cut(document.activeElement!, { clipboardData });
  const plain = data(); plain.setData('text/plain', clipboardData.getData('text/plain'));
  fireEvent.click(screen.getByRole('treeitem', { name: 'Target' }));
  fireEvent.paste(document.activeElement!, { clipboardData: plain });
  expect(screen.getAllByRole('treeitem').map(el => el.getAttribute('data-row-id'))).toEqual(['target', 'root', 'child']);
});
