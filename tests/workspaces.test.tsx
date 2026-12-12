// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Workspace from '../web/Workspace';
import App from '../web/App';
import { STORAGE_KEY, WORKSPACES_KEY, loadWorkspaces, workspaceKey } from '../web/storage';
import { CATALOG_KEY } from '../web/toolCatalog';
import { serializeForest } from '../web/tree';

const original = serializeForest([
  { id: 'a', title: 'Paper', tool: 'Zotero', done: false, children: [] },
  { id: 'b', title: 'Meeting', done: false, children: [] },
]);
beforeEach(() => { localStorage.clear(); localStorage.setItem(STORAGE_KEY, original); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const toggle = () => button(/^Workspace /);
const nameField = () => screen.getByRole('textbox', { name: 'Workspace name' });
const titles = () => screen.queryAllByLabelText('Task title').map(node => (node as HTMLInputElement).value);

async function create(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(toggle());
  await user.click(button('+ New workspace'));
  await user.type(nameField(), name);
  await user.click(button('Create workspace'));
}
async function switchTo(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(toggle());
  await user.click(button(name));
}

it('keeps legacy data in place and remembers the active tree, names, tools and appearance', async () => {
  const user = userEvent.setup();
  const view = render(<Workspace />);
  expect(titles()).toEqual(['Paper', 'Meeting']);
  expect(localStorage.getItem(WORKSPACES_KEY)).toBeNull();
  await user.click(toggle());
  await user.click(button('Rename workspace'));
  await user.clear(nameField());
  await user.keyboard('Research{Enter}');
  await user.click(button('Settings'));
  await user.click(screen.getByLabelText('Dark mode'));
  await user.click(button('Leaf drawings'));
  await user.click(button('Close settings'));
  await create(user, ' Courses ');
  expect(document.querySelector('.leaf-drawings')).toBeTruthy();
  expect(titles()).toEqual([]);
  expect(document.documentElement.dataset.theme).toBe('dark');
  const courses = loadWorkspaces(localStorage).active;
  expect(localStorage.getItem(workspaceKey(CATALOG_KEY, courses))).not.toContain('Zotero');
  await user.click(button('+ Add root task'));
  await user.keyboard('Lecture{Escape}');
  await create(user, 'Chores');
  await user.click(button('+ Add root task'));
  await user.keyboard('Laundry');
  expect(localStorage.getItem(STORAGE_KEY)).toBe(original);
  await switchTo(user, 'Research');
  expect(document.querySelector('.leaf-drawings')).toBeNull();
  await switchTo(user, 'Courses');
  view.unmount();
  render(<Workspace />);
  expect(button('Workspace Courses')).toBeTruthy();
  expect(titles()).toEqual(['Lecture']);
  await switchTo(user, 'Chores');
  expect(titles()).toEqual(['Laundry']);
  await switchTo(user, 'Research');
  expect(titles()).toEqual(['Paper', 'Meeting']);
  expect(localStorage.getItem(CATALOG_KEY)).toContain('Zotero');
});

it('restores workspace-local view and undo stacks, cancels pending cuts and treats cross-space paste as a copy', async () => {
  const user = userEvent.setup();
  render(<App />);
  await user.click(button('Focus subtree Paper'));
  await user.click(button('Add child to Paper'));
  await user.keyboard('Write{Escape}');
  const source = screen.getByRole('treeitem', { name: 'Write' });
  const values = new Map<string, string>();
  const clipboardData = { setData: (type: string, data: string) => values.set(type, data), getData: (type: string) => values.get(type) ?? '' };
  fireEvent.cut(source, { clipboardData });
  expect(source.classList.contains('pre-cut')).toBe(true);
  await create(user, 'Courses');
  expect((button('Undo') as HTMLButtonElement).disabled).toBe(true);
  fireEvent.paste(button('+ Add root task'), { clipboardData });
  expect(titles()).toEqual(['Write']);
  await user.click(button('Undo'));
  expect(titles()).toEqual([]);
  await switchTo(user, 'Main');
  expect(titles()).toEqual(['Paper', 'Write']);
  expect(document.querySelector('.pre-cut')).toBeNull();
  expect(screen.getByRole('treeitem', { name: 'Write' }).getAttribute('aria-selected')).toBe('true');
  await user.click(button('Undo'));
  expect(titles()).toEqual(['Paper', '']);
  await switchTo(user, 'Courses');
  await user.click(button('Redo'));
  expect(titles()).toEqual(['Write']);
});

it('isolates import, export and deletion, including cancellation and protection of the last workspace', async () => {
  const user = userEvent.setup();
  render(<App />);
  await create(user, 'Courses');
  const id = loadWorkspaces(localStorage).active;
  const file = new File(['- [ ] Lecture'], 'plan.md');
  file.arrayBuffer = async () => new TextEncoder().encode('- [ ] Lecture').buffer;
  await user.upload(screen.getByLabelText('Markdown import'), file);
  await user.click(await screen.findByText('Import tree'));
  const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  const url = vi.fn((_content: Blob) => 'blob:test');
  vi.stubGlobal('URL', { createObjectURL: url, revokeObjectURL: vi.fn() });
  await user.click(button('Settings'));
  await user.click(button('Export Markdown'));
  const reader = new FileReader();
  const content = new Promise(resolve => { reader.onload = () => resolve(reader.result); });
  reader.readAsText(url.mock.calls[0][0]);
  expect(await content).toBe('- [ ] Lecture\n');
  expect((download.mock.instances[0] as HTMLAnchorElement).download).toBe('branchfold-Courses.md');
  await user.click(button('Close settings'));
  await user.click(toggle());
  await user.click(button('Delete workspace'));
  await user.click(button('Cancel'));
  expect(titles()).toEqual(['Lecture']);
  await user.click(toggle());
  await user.click(button('Delete workspace'));
  await user.click(button('Delete permanently'));
  expect(titles()).toEqual(['Paper', 'Meeting']);
  expect(localStorage.getItem(STORAGE_KEY)).toBe(original);
  expect(localStorage.getItem(workspaceKey(STORAGE_KEY, id))).toBeNull();
  expect(localStorage.getItem(workspaceKey(CATALOG_KEY, id))).toBeNull();
  await user.click(toggle());
  expect(screen.queryByText('Delete workspace')).toBeNull();
});

it('rejects empty or duplicate names and supports Escape and Chinese mode', async () => {
  const user = userEvent.setup();
  render(<App />);
  await user.click(toggle());
  await user.click(button('+ New workspace'));
  await user.type(nameField(), '  ');
  expect((button('Create workspace') as HTMLButtonElement).disabled).toBe(true);
  await user.keyboard('mAIN{Enter}');
  expect(screen.getByRole('alert').textContent).toContain('already exists');
  fireEvent.keyDown(nameField(), { key: 'Escape', isComposing: true });
  expect(nameField()).toBeTruthy();
  await user.keyboard('{Escape}');
  expect(document.activeElement).toBe(toggle());
  await user.click(button('Settings'));
  await user.click(screen.getByLabelText('Chinese mode'));
  await user.click(button('关闭设置'));
  await user.click(button('工作区 Main'));
  await user.click(button('+ 新建工作区'));
  await user.type(screen.getByLabelText('工作区名称'), '研究{Enter}');
  expect(button('工作区 研究')).toBeTruthy();
});

it('keeps unsaved edits visible on storage failure and refuses stale workspace changes', async () => {
  const user = userEvent.setup();
  render(<App />);
  await create(user, 'Courses');
  const stored = localStorage.getItem(WORKSPACES_KEY)!;
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
  await switchTo(user, 'Main');
  expect(screen.getByRole('alert').textContent).toContain('could not be saved');
  await user.keyboard('{Escape}');
  await user.click(button('+ Add root task'));
  await user.keyboard('Keep');
  vi.restoreAllMocks();
  await switchTo(user, 'Main');
  expect(titles()).toEqual(['Keep']);
  expect(localStorage.getItem(WORKSPACES_KEY)).toBe(stored);
  await user.keyboard('{Escape}');
  await user.click(screen.getByDisplayValue('Keep'));
  await user.keyboard('!');
  localStorage.setItem(WORKSPACES_KEY, stored.replace('Courses', 'Changed elsewhere'));
  await switchTo(user, 'Main');
  expect(titles()).toEqual(['Keep!']);
  expect(localStorage.getItem(WORKSPACES_KEY)).toContain('Changed elsewhere');
});

it('protects unreadable trees and workspace lists and keeps VS Code file-backed', async () => {
  const user = userEvent.setup();
  const view = render(<App />);
  await create(user, 'Courses');
  localStorage.setItem(STORAGE_KEY, 'broken');
  await switchTo(user, 'Main');
  expect(screen.getByRole('alert').textContent).toContain('could not be opened');
  await switchTo(user, 'Courses');
  expect(button('+ Add root task')).toBeTruthy();
  expect(localStorage.getItem(STORAGE_KEY)).toBe('broken');
  view.unmount();
  localStorage.setItem(WORKSPACES_KEY, 'broken');
  const invalid = render(<App />);
  expect(screen.getByRole('alert').textContent).toContain('workspace list');
  expect(localStorage.getItem(WORKSPACES_KEY)).toBe('broken');
  invalid.unmount();
  render(<App document={{ initialForest: [], onChange: vi.fn(), onExport: vi.fn(), onSave: vi.fn(), status: '', toolbar: null }} />);
  expect(screen.queryByRole('button', { name: /^Workspace / })).toBeNull();
  expect(button('+ Add root task')).toBeTruthy();
});
