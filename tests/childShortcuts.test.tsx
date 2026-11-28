// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import App from '../web/App';
import { importMarkdown, exportMarkdown } from '../web/markdown';
import { parseForest, serializeForest } from '../web/tree';
afterEach(() => { cleanup(); localStorage.clear(); });
for (const host of [false, true]) for (const edit of [false, true]) for (const last of [false, true]) {
  it(`creates ${last ? 'last' : 'first'} child in ${edit ? 'edit' : 'navigation'} mode, host=${host}`, () => {
    const tree = importMarkdown('- [ ] Parent\n  - [ ] Existing A\n  - [ ] Existing B\n');
    localStorage.setItem('branchfold.tree.v1', serializeForest(tree));
    const onChange = vi.fn();
    render(<App document={host ? { initialForest: tree, onChange, onExport: vi.fn(), onSave: vi.fn(), status: '', toolbar: null } : undefined} />);
    const row = screen.getByRole('treeitem', { name: 'Parent' });
    const input = within(row).getByRole('textbox');
    fireEvent.click(edit ? input : row);
    fireEvent.keyDown(edit ? input : row, { key: edit ? 'Enter' : 'c', ctrlKey: edit, altKey: last });
    const nodes = host ? onChange.mock.calls.at(-1)![0] : parseForest(localStorage.getItem('branchfold.tree.v1')!);
    expect(nodes[0].children.map((node: { title: string }) => node.title)).toEqual(last ? ['Existing A', 'Existing B', ''] : ['', 'Existing A', 'Existing B']);
    expect((document.activeElement as HTMLInputElement).value).toBe('');
    expect((document.activeElement as HTMLInputElement).readOnly).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getAllByRole('treeitem')).toHaveLength(3);
  });
}
it('ignores composition-confirming child shortcuts and opens folded parents for navigation creation', () => {
  localStorage.setItem('branchfold.tree.v1', serializeForest(importMarkdown('- [ ] Parent\n  - [ ] Child\n')));
  render(<App />);
  const row = screen.getByRole('treeitem', { name: 'Parent' });
  const input = within(row).getByRole('textbox');
  fireEvent.click(input);
  fireEvent.compositionStart(input);
  fireEvent.keyDown(input, { key: 'Enter', ctrlKey: true, altKey: true, isComposing: true });
  expect(screen.getAllByRole('treeitem')).toHaveLength(2);
  fireEvent.compositionEnd(input);
  fireEvent.keyDown(input, { key: 'Escape' });
  fireEvent.keyDown(row, { key: 'ArrowLeft' });
  expect(screen.getAllByRole('treeitem')).toHaveLength(1);
  fireEvent.keyDown(row, { key: 'c' });
  expect(screen.getAllByRole('treeitem')).toHaveLength(3);
  expect(screen.queryByRole('button', { name: 'Deadline' })).toBeNull();
});
it('ignores legacy deadline values while preserving tool and other metadata', () => {
  for (const deadline of ['2026-11-30', 'invalid', null, { anything: true }]) {
    const tree = importMarkdown(`- [ ] Task <!--branchfold:${JSON.stringify({ tool: 'VSCode', deadline, extra: 1 })}-->\n`);
    expect(tree[0]).toMatchObject({ title: 'Task', tool: 'VSCode', metadata: { extra: 1 } });
    expect(exportMarkdown(tree)).not.toContain('deadline');
    const oldBackup = JSON.stringify({ version: 1, nodes: [{ ...tree[0], deadline }] });
    expect(parseForest(oldBackup)[0]).not.toHaveProperty('deadline');
  }
  expect(exportMarkdown(importMarkdown('- [ ] Task <!--branchfold:{"deadline":"bad"}-->\n'))).toBe('- [ ] Task\n');
});
