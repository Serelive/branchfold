import { expect, it } from 'vitest';
import { calendarDay, deadlineWaves, localDate, validDeadline } from '../web/deadlines';
import { importMarkdown, exportMarkdown, saveMarkdown, treeSignature } from '../web/markdown';
import { deleteNode, moveRelative, parseForest, serializeForest, visibleNodes } from '../web/tree';

const source = '- [ ] Project <!--branchfold:{"deadline":"2026-11-30"}-->\n  - [ ] Task A <!--branchfold:{"tool":"VSCode","deadline":"2026-11-20"}-->\n    - [ ] Detail\n  - [ ] Task B <!--branchfold:{"deadline":"2026-12-05"}-->\n  - [ ] Task C\n';
it('keeps all three parent/child waves on one scale, including a child later than its parent', () => {
  const tree = importMarkdown(source);
  const waves = deadlineWaves(tree, visibleNodes(tree, new Set()), '2026-11-18');
  expect(waves).toHaveLength(3);
  expect(waves.map(w => [w.title, w.rows.length, w.position])).toEqual([
    ['Task A', 2, 2 / 17], ['Task B', 1, 1], ['Project', 5, 12 / 17],
  ]);
  expect(deadlineWaves(tree, visibleNodes(tree, new Set([tree[0].id])), '2026-11-18').map(w => [w.title, w.rows.length])).toEqual([['Project', 1]]);
  expect(deadlineWaves(tree, [tree[0].children[0]], '2026-11-18').map(w => w.title)).toEqual(['Task A', 'Project']);
});
it('retains deadlines across backups, moves, deletion, and Markdown reopening', () => {
  const tree = importMarkdown(source);
  expect(treeSignature(importMarkdown(exportMarkdown(tree)))).toBe(treeSignature(tree));
  expect(parseForest(serializeForest(tree))).toEqual(tree);
  const moved = moveRelative(tree, tree[0].children[0].id, tree[0].children[1].id, 'inside');
  expect(deadlineWaves(moved, visibleNodes(moved, new Set()), '2026-11-18').find(w => w.title === 'Task B')?.rows).toHaveLength(3);
  const removed = deleteNode(moved, tree[0].children[1].id);
  expect(deadlineWaves(removed, visibleNodes(removed, new Set()))).toHaveLength(1);
});
it('validates date-only values and uses calendar days across DST and year boundaries', () => {
  for (const date of ['2026-02-29', '2026-13-01', '2026-11-1', '0000-01-01', 'no']) expect(validDeadline(date)).toBe(false);
  expect(validDeadline('2028-02-29')).toBe(true);
  expect(calendarDay('2026-03-09') - calendarDay('2026-03-08')).toBe(1);
  expect(localDate(new Date(2026, 10, 18, 23, 59))).toBe('2026-11-18');
  const tree = importMarkdown(source);
  tree[0].deadline = '2099-01-01'; tree[0].children[0].deadline = '2026-11-18';
  const waves = deadlineWaves(tree, visibleNodes(tree, new Set()), '2026-12-05');
  expect(waves.map(w => w.position)).toEqual([0, 0, 1]);
  expect(deadlineWaves(importMarkdown('- [ ] No date\n'), [], '2026-11-18')).toEqual([]);
  expect(() => parseForest(serializeForest([{ ...tree[0], deadline: 'bad' }]))).toThrow();
});
it('patches only the deadline, preserving tools, unknown fields, prose, CRLF, and formatting', () => {
  const raw = '\uFEFF# Plan\r\n\r\nNotes\r\n* [ ] **Read** [guide](a.md) <!--branchfold:{"tool":"VSCode","extra":{"a":1},"deadline":"2026-11-20"}-->\r\n\r\n  Supporting notes\r\n';
  const tree = importMarkdown(raw);
  expect(saveMarkdown(raw, tree)).toBe(raw);
  tree[0].deadline = '2026-12-01';
  const updated = saveMarkdown(raw, tree);
  expect(updated).toBe(raw.replace('2026-11-20', '2026-12-01'));
  expect(importMarkdown(updated)[0]).toMatchObject({ tool: 'VSCode', metadata: { extra: { a: 1 } }, deadline: '2026-12-01' });
  delete tree[0].deadline;
  expect(saveMarkdown(raw, tree)).toBe(raw.replace(',"deadline":"2026-11-20"', ''));
  expect(exportMarkdown(tree).match(/<!--branchfold:/g)).toHaveLength(1);
});
it('adds deadlines to plain and blank tasks and refuses ambiguous comments', () => {
  for (const raw of ['# Title\n- [ ] Task  \n\nNote\n', '- [ ]\r\n', '> - [ ] Quoted\n']) {
    const tree = importMarkdown(raw); tree[0].deadline = '2026-11-20';
    const saved = saveMarkdown(raw, tree);
    expect(importMarkdown(saved)[0].deadline).toBe('2026-11-20');
    expect(saved.replace(' <!--branchfold:{"deadline":"2026-11-20"}-->', '')).toBe(raw);
  }
  const raw = '- [ ] Task <!--branchfold:bad-->\n';
  const tree = importMarkdown(raw); tree[0].deadline = '2026-11-20';
  expect(() => saveMarkdown(raw, tree)).toThrow('ambiguous');
});
it('renders distinct deeply nested deadlines even when dates coincide or are overdue', () => {
  const tree = importMarkdown('- [ ] Root <!--branchfold:{"deadline":"2026-11-01"}-->\n  - [ ] Branch <!--branchfold:{"deadline":"2026-11-01"}-->\n    - [ ] Leaf <!--branchfold:{"deadline":"2026-11-01"}-->\n');
  const waves = deadlineWaves(tree, visibleNodes(tree, new Set()), '2026-11-18');
  expect(waves.map(wave => wave.rows.length)).toEqual([1, 2, 3]);
  expect(new Set(waves.map(wave => wave.id)).size).toBe(3);
  expect(waves.every(wave => wave.position === 0 && wave.days === -17)).toBe(true);
});
