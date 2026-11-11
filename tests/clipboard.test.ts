import { expect, it } from 'vitest';
import { completedBranches } from '../web/outlineOperations';
import { pasteTree, readClipboardTree } from '../web/clipboard';
import { serializeForest, visibleNodes, type TaskNode } from '../web/tree';
const node = (id: string, done = false, children: TaskNode[] = []): TaskNode => ({ id, title: id, done, children });

it('folds only checked branches with every descendant finished, including nested branches', () => {
  const forest = [node('complete', true, [node('nested', true, [node('leaf', true)])]),
    node('unfinished-parent', false, [node('done', true)]),
    node('mixed', true, [node('checked-child', true, [node('open')])])];
  const before = serializeForest(forest);
  expect([...completedBranches(forest)]).toEqual(['nested', 'complete']);
  expect(serializeForest(forest)).toBe(before);
});

it('pastes snapshots with fresh IDs, preserving tools and hierarchy after the selected sibling', () => {
  const source = { ...node('source', true, [node('child')]), tools: ['VSCode', 'Notion'] };
  const forest = [node('root', false, [source, node('following')])];
  const once = pasteTree(forest, [source], 'source');
  const twice = pasteTree(once.forest, [source], once.id);
  expect(twice.forest[0].children.map(n => n.title)).toEqual(['source', 'source', 'source', 'following']);
  expect(twice.forest[0].children[1].tools).toEqual(source.tools);
  const nodes = visibleNodes(twice.forest, new Set());
  expect(new Set(nodes.map(n => n.id)).size).toBe(nodes.length);
  expect(forest[0].children).toHaveLength(2);
  expect(pasteTree([], [source], null).forest).toHaveLength(1);
  expect(() => pasteTree(forest, [source], 'missing')).toThrow();
});

it('reads interoperable Markdown and validated JSON and rejects invalid or oversized clipboard data', () => {
  expect(readClipboardTree('', '- [ ] Title\n  - [x] Child')[0].children[0].done).toBe(true);
  expect(readClipboardTree(serializeForest([node('a')]), '')[0].id).toBe('a');
  expect(() => readClipboardTree('{bad', '- [ ] Valid')).toThrow();
  expect(() => readClipboardTree('', 'plain prose')).toThrow('no checklist tasks');
  expect(() => readClipboardTree('', 'x'.repeat(2 * 1024 * 1024 + 1))).toThrow('2 MB');
});
