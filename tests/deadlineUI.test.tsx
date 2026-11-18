// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import App from '../web/App';
import { importMarkdown } from '../web/markdown';
afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals(); });
it.each([false, true])('assigns, edits, removes and undoes deadlines with tool labels intact (host=%s)', host => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  const tree = importMarkdown('- [ ] Parent <!--branchfold:{"tool":"VSCode"}-->\n  - [ ] Child\n');
  localStorage.setItem('branchfold.tree.v1', JSON.stringify({ version: 1, nodes: tree }));
  const onChange = vi.fn();
  render(<App document={host ? { initialForest: tree, onChange, onExport: vi.fn(), onSave: vi.fn(), toolbar: null, status: '' } : undefined} />);
  const selected = screen.getByRole('treeitem', { name: 'Child' });
  fireEvent.click(screen.getByRole('button', { name: 'Deadline' }));
  expect(selected.getAttribute('aria-selected')).toBe('true');
  fireEvent.click(screen.getByRole('button', { name: 'Actions for Parent' }));
  const date = screen.getByLabelText('Deadline for Parent');
  fireEvent.change(date, { target: { value: '2026-11-30' } });
  expect(screen.getByRole('group', { name: 'Parent: 2026-11-30' })).toBeTruthy();
  expect(screen.getByTitle('VSCode')).toBeTruthy();
  fireEvent.change(date, { target: { value: '2026-12-01' } });
  expect(screen.getByRole('group', { name: 'Parent: 2026-12-01' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Remove deadline' }));
  expect(screen.queryByRole('group', { name: /Parent: 2026/ })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
  expect(screen.getByRole('group', { name: 'Parent: 2026-12-01' })).toBeTruthy();
  const nodes = host ? onChange.mock.calls.at(-1)![0] : JSON.parse(localStorage.getItem('branchfold.tree.v1')!).nodes;
  expect(nodes[0]).toMatchObject({ deadline: '2026-12-01', tool: 'VSCode' });
});
