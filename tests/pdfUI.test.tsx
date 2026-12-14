// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../web/App';
import { importMarkdown } from '../web/markdown';
import { renderPdf } from '../web/pdf';

vi.mock('../web/pdf', () => ({ renderPdf: vi.fn(async () => new Uint8Array([1, 2, 3])) }));
afterEach(() => { cleanup(); localStorage.clear(); vi.clearAllMocks(); });

it('exports the selected subtree, its whole project or the document without editing or saving', async () => {
  const tree = importMarkdown('- [ ] Root\n  - [ ] Draft\n    - [x] Notes <!--branchfold:{"hidden":true}-->\n  - [ ] Review\n- [x] Other <!--branchfold:{"archived":true}-->\n');
  const user = userEvent.setup();
  const host = { initialForest: tree, name: 'plan.md', onChange: vi.fn(), onSave: vi.fn(), onExport: vi.fn(), status: '', toolbar: null };
  render(<App document={host} />);
  await user.click(screen.getByRole('button', { name: 'Settings' }));
  const scope = screen.getByLabelText('PDF scope');
  const button = screen.getByRole('button', { name: 'Export as PDF' });
  for (const [value, type, nodes, name] of [
    ['branch', 'Subtree', [tree[0].children[0]], 'Draft'],
    ['project', 'Project', [tree[0]], 'Root'],
    ['all', 'Document', tree, 'plan.md'],
  ] as const) {
    await user.selectOptions(scope, value);
    await user.click(button);
    await waitFor(() => expect(renderPdf).toHaveBeenLastCalledWith(nodes, type, name, expect.any(Function)));
    expect(host.onExport).toHaveBeenLastCalledWith({ format: 'pdf', name, bytes: expect.any(ArrayBuffer) });
  }
  expect(host.onChange).not.toHaveBeenCalled();
  expect(host.onSave).not.toHaveBeenCalled();
});

it('disables PDF export for an empty workspace', async () => {
  render(<App />);
  await userEvent.click(screen.getByRole('button', { name: 'Settings' }));
  expect((screen.getByRole('button', { name: 'Export as PDF' }) as HTMLButtonElement).disabled).toBe(true);
});
