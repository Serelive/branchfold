// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
const { postMessage } = vi.hoisted(() => ({ postMessage: vi.fn() }));
vi.mock('../web/documentHost', () => ({ documentHost: { postMessage } }));
import Workspace from '../web/Workspace';
import { STORAGE_KEY } from '../web/storage';
import { parseForest } from '../web/tree';
beforeEach(() => { localStorage.clear(); });
afterEach(() => { cleanup(); vi.clearAllMocks(); });
function snapshot(source: string, version: number) {
  act(() => { window.dispatchEvent(new MessageEvent('message', { data: { type: 'snapshot', document: { source, version, name: 'plan.md', dirty: false } } })); });
}
const saves = () => postMessage.mock.calls.map(([request]) => request).filter(r => r.type === 'save');
it('uses the shared editor, stages basic operations and saves only on request', async () => {
  const user = userEvent.setup(); render(<Workspace />); snapshot('# Plan\n- [ ] Original\n', 1);
  await user.click(screen.getByDisplayValue('Original')); await user.type(screen.getByDisplayValue('Original'), ' edited');
  await user.keyboard('{Enter}Child{Tab}{Escape}');
  expect(screen.getByDisplayValue('Child')).toBeTruthy();
  expect(saves()).toHaveLength(0); expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  await user.click(screen.getByText('Save document'));
  const request = saves()[0];
  const tree = parseForest(request.tree);
  expect(tree[0].title).toBe('Original edited'); expect(tree[0].children[0].title).toBe('Child');
  expect(request.source).toBe('# Plan\n- [ ] Original\n'); expect(request.version).toBe(1);
  act(() => { window.dispatchEvent(new MessageEvent('message', { data: { type: 'saveResult', requestId: request.requestId, ok: true, message: 'Saved', document: { source: '- [ ] Original edited\n  - [ ] Child\n', version: 2, dirty: false, name: 'plan.md' } } })); });
  expect(screen.queryByText('Unsaved tree changes')).toBeNull();
  await user.click(screen.getByText('Undo')); expect(screen.getByText('Unsaved tree changes')).toBeTruthy();
});
it('automatically refreshes clean trees but retains unsaved edits on external conflict', async () => {
  const user = userEvent.setup(); render(<Workspace />); snapshot('- [ ] First\n', 1); snapshot('- [ ] External\n', 2);
  expect(screen.getByDisplayValue('External')).toBeTruthy();
  await user.click(screen.getByDisplayValue('External')); await user.type(screen.getByDisplayValue('External'), ' local');
  snapshot('- [ ] Newer\n', 3);
  expect(screen.getByDisplayValue('External local')).toBeTruthy(); expect((screen.getByText('Save document') as HTMLButtonElement).disabled).toBe(true);
  await user.click(screen.getByText('Reload source')); await user.click(screen.getByText('Keep editing')); expect(screen.getByDisplayValue('External local')).toBeTruthy();
  await user.click(screen.getByText('Reload source')); await user.click(screen.getByText('Discard edits and reload'));
  expect(screen.getByDisplayValue('Newer')).toBeTruthy(); expect(saves()).toHaveLength(0);
});
it('keeps edits after save failure and exports the working tree through the host', async () => {
  const user = userEvent.setup(); render(<Workspace />); snapshot('- [ ] A\n', 1);
  await user.click(screen.getByDisplayValue('A')); await user.type(screen.getByDisplayValue('A'), 'B');
  await user.keyboard('{Control>}s{/Control}'); const request = saves()[0];
  act(() => { window.dispatchEvent(new MessageEvent('message', { data: { type: 'saveResult', requestId: request.requestId, ok: false, message: 'Permission denied', document: { source: '- [ ] A\n', version: 1, dirty: false, name: 'plan.md' } } })); });
  expect(screen.getByDisplayValue('AB')).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Settings' }));
  await user.click(screen.getByRole('button', { name: 'Export Markdown' }));
  expect(postMessage.mock.calls.at(-1)?.[0]).toMatchObject({ type: 'export', format: 'md' });
});

it('restores recovery drafts and rebases restarted editor versions only for identical source', async () => {
  const user = userEvent.setup(); render(<Workspace />);
  const tree = JSON.stringify({ version: 1, nodes: [{ id: 'draft', title: 'Recovered', done: false, children: [] }] });
  act(() => { window.dispatchEvent(new MessageEvent('message', { data: { type: 'restoreDraft', document: { source: '- [ ] Original\n', version: 90, name: 'plan.md', dirty: false }, tree } })); });
  snapshot('- [ ] Original\n', 1);
  expect(screen.getByDisplayValue('Recovered')).toBeTruthy();
  await user.click(screen.getByText('Save document'));
  expect(saves()[0].version).toBe(1);
  expect(parseForest(saves()[0].tree)[0].title).toBe('Recovered');
});

it('translates document controls with the shared Chinese mode without saving the source', async () => {
  const user = userEvent.setup(); render(<Workspace />); snapshot('- [ ] Original\n', 1);
  await user.click(screen.getByRole('button', { name: 'Settings' }));
  await user.click(screen.getByRole('checkbox', { name: 'Chinese mode' }));
  expect(screen.getByRole('button', { name: '保存文档' })).toBeTruthy();
  expect(screen.getByRole('button', { name: '打开源文件' })).toBeTruthy();
  expect(screen.getByDisplayValue('Original')).toBeTruthy();
  expect(saves()).toHaveLength(0);
  await user.keyboard('{Escape}');
  await user.click(screen.getByRole('button', { name: '保存文档' }));
  expect(saves()).toHaveLength(1);
});

it('keeps the document queue and undo history through an explicit Markdown save', async () => {
  const user = userEvent.setup();
  render(<Workspace />);
  snapshot('- [ ] Talk <!--branchfold:{"tool":"Notion"}-->\n', 1);
  await user.click(screen.getByLabelText('Queue'));
  await user.click(document.querySelector('.queue-date button:last-child')!);
  const date = document.querySelector('time')!.dateTime;
  expect(saves()).toHaveLength(0);
  expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  await user.click(screen.getByText('Save document'));
  const request = saves()[0];
  expect(parseForest(request.tree)[0]).toMatchObject({ tool: 'Notion', metadata: { queueDate: date, queueOrder: 1 } });
  const source = `- [ ] Talk <!--branchfold:{"queueDate":"${date}","queueOrder":1,"tool":"Notion"}-->\n`;
  act(() => { window.dispatchEvent(new MessageEvent('message', { data: { type: 'saveResult',
    requestId: request.requestId, ok: true, message: 'Saved', document: { source, version: 2, dirty: false, name: 'plan.md' } } })); });
  expect(screen.getByLabelText('Move Talk in queue')).toBeTruthy();
  await user.click(screen.getByText('Undo'));
  expect(screen.queryByLabelText('Move Talk in queue')).toBeNull();
  expect(screen.getByText('Unsaved tree changes')).toBeTruthy();
});

it('keeps goals in the document draft and explicit save, isolated from the browser map', async () => {
  const user = userEvent.setup();
  render(<Workspace />);
  snapshot('- [ ] Submit\n  - [ ] Draft\n', 1);
  await user.click(screen.getByLabelText('Goals'));
  expect(document.querySelectorAll('.goal-project')).toHaveLength(1);
  await user.click(screen.getAllByText('+ Goal')[0]);
  await user.keyboard('Apply{Enter}');
  await user.click(screen.getByLabelText('Connect Apply'));
  await user.click(screen.getByText('Submit'));
  const draft = postMessage.mock.calls.at(-1)![0];
  expect(draft).toMatchObject({ type: 'draft', dirty: true });
  expect(saves()).toHaveLength(0);
  expect(localStorage.getItem('branchfold.goals.v1')).toBeNull();
  await user.click(screen.getByText('Save document'));
  expect(saves()[0].tree).toEqual(draft.tree);
  expect(JSON.parse(draft.tree).goals[0].projects).toEqual([parseForest(draft.tree)[0].id]);
});

it('filters document exports independently of Save and redirects workspace backups to the browser', async () => {
  const user = userEvent.setup();
  const view = render(<Workspace />);
  snapshot('- [ ] Paper <!--branchfold:{"goalIds":["g"],"queueDate":"2026-12-20"}-->\n\n<!--branchfold-goals:[{"id":"g","title":"Learn","level":1,"parents":[]} ]-->\n', 1);
  await user.click(screen.getByRole('button', { name: 'Settings' }));
  expect(screen.queryByLabelText('Export scope')).toBeNull();
  await user.click(screen.getByLabelText('Include goals'));
  await user.click(screen.getByLabelText('Include queue'));
  await user.click(screen.getByRole('button', { name: 'Export JSON' }));
  const exported = postMessage.mock.calls.at(-1)?.[0];
  expect(exported.type).toBe('export');
  expect(exported.tree).not.toMatch(/Learn|queueDate/);
  await user.click(screen.getByRole('button', { name: 'Close settings' }));
  await user.click(screen.getByText('Save document'));
  expect(saves()[0].tree).toContain('Learn');
  expect(saves()[0].tree).toContain('queueDate');
  view.unmount();
  render(<Workspace />);
  snapshot('<!--branchfold-workspaces:{"version":2}-->\n\n## Work\n- [ ] Paper\n', 2);
  expect(screen.getByRole('alert').textContent).toMatch(/browser/);
  expect(screen.queryByText('Save document')).toBeNull();
});
