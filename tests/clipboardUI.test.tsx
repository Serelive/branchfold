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

for (const host of [false, true]) it(`copies, cuts, pastes and undoes a whole subtree in ${host ? 'VS Code' : 'browser'} mode`, () => {
  const onChange = vi.fn();
  localStorage.setItem(STORAGE_KEY, serializeForest(forest));
  render(<App {...(host ? { document: { initialForest: forest, onChange, onExport: vi.fn(), onSave: vi.fn(), status: '', toolbar: null } } : {})} />);
  const clipboardData = data();
  const root = screen.getByRole('treeitem', { name: 'Root' });
  fireEvent.copy(root, { clipboardData });
  expect(clipboardData.getData('text/plain')).toContain('- [x] Child');
  expect(JSON.parse(clipboardData.getData(TREE_CLIPBOARD_TYPE)).nodes[0].tool).toBe('VSCode');
  fireEvent.cut(root, { clipboardData });
  expect(screen.queryAllByRole('treeitem')).toHaveLength(0);
  expect(document.activeElement).toBe(screen.getByRole('button', { name: '+ Add root task' }));
  fireEvent.paste(document.activeElement!, { clipboardData });
  expect(screen.getAllByRole('treeitem')).toHaveLength(2);
  expect(screen.getByRole('treeitem', { name: 'Root' }).getAttribute('data-row-id')).not.toBe('root');
  fireEvent.keyDown(document.activeElement!, { key: 'z', ctrlKey: true });
  expect(screen.queryAllByRole('treeitem')).toHaveLength(0);
  fireEvent.keyDown(document.activeElement!, { key: 'z', ctrlKey: true });
  expect(screen.getByRole('treeitem', { name: 'Root' }).getAttribute('data-row-id')).toBe('root');
  if (host) {
    expect(onChange).toHaveBeenCalledTimes(4);
    expect(localStorage.getItem(STORAGE_KEY)).toBe(serializeForest(forest));
  }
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

it('folds finished branches on opening and keeps unfinished descendants visible', () => {
  const nodes: Forest = [{ ...forest[0], done: true }, { id: 'mixed', title: 'Mixed', done: true, children: [{ id: 'todo', title: 'Todo', done: false, children: [] }] }];
  localStorage.setItem(STORAGE_KEY, serializeForest(nodes));
  render(<App />);
  expect(screen.getByRole('treeitem', { name: 'Root' }).getAttribute('aria-expanded')).toBe('false');
  expect(screen.queryByRole('treeitem', { name: 'Child' })).toBeNull();
  expect(screen.getByRole('treeitem', { name: 'Todo' }).getAttribute('aria-selected')).toBe('true');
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
