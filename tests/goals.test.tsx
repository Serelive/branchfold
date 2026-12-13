// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../web/App';
import { connectGoals, connectProject, GOALS_KEY, loadGoals, projectKey, projectRoots, readGoals, removeGoal, type Goal } from '../web/goals';
import { exportPlan, importPlan, parsePlan, planSignature, serializePlan } from '../web/goalDocument';
import { saveForest, WORKSPACES_KEY } from '../web/storage';
import type { TaskNode } from '../web/tree';

const goal = (id: string, level = 1, parents: string[] = [], projects: string[] = []): Goal =>
  ({ id, title: id, level, parents, projects });
const root: TaskNode = { id: 'a', title: 'Send proposal', done: false, tool: 'VSCode', metadata: { queueDate: '2027-01-01' },
  children: [{ id: 'b', title: 'Draft', children: [], done: false }] };
const button = (name: string) => screen.getByRole('button', { name });
const saved = () => loadGoals(localStorage.getItem(GOALS_KEY));
afterEach(() => { cleanup(); localStorage.clear(); });

it('supports multiple parents, shared projects and uneven depth, rejects cycles, shortcuts and subtasks', () => {
  let goals = [goal('A'), goal('B'), goal('C', 2, ['A']), goal('D', 2, ['B']), goal('E', 3, ['C'])];
  goals = connectGoals(goals, goals[2], goals[1]);
  expect(goals[2].parents).toEqual(['A', 'B']);
  expect(connectGoals(goals, goals[1], goals[4])).toBe(goals);
  expect(connectGoals(goals, goals[2], goals[3])).toBe(goals);
  const roots = new Set(projectRoots([{ forest: [root] }]).map(p => p.key));
  expect(connectProject(goals, goals[2], 'a', roots)).toBe(goals);
  expect(connectProject(goals, goals[4], 'b', roots)).toBe(goals);
  goals = connectProject(goals, goals[4], 'a', roots);
  goals = connectProject(goals, goals[3], 'a', roots);
  expect(connectGoals(goals, goals[3], goals[4])).toBe(goals);
  expect(readGoals(goals).slice(3).map(g => g.projects)).toEqual([['a'], ['a']]);
  goals = removeGoal(goals, goals[2]);
  goals = removeGoal(goals, goals[2]);
  expect(readGoals(goals)[2]).toEqual(goal('E', 2, [], ['a']));
  expect(() => readGoals([goal('A', 1, ['B']), goal('B', 2, ['A'])])).toThrow();
  expect(() => readGoals([goal('A', 1, [], ['a']), goal('B', 2, ['A'])])).toThrow();
});

it('round-trips a document map across new editor IDs, source reordering, tool labels, JSON drafts and goal-only plans', () => {
  const goals = [goal('A'), { ...goal('B', 2, ['A'], ['a']), title: 'Grow --> <能力>' }];
  expect(parsePlan(serializePlan([root], goals))).toEqual({ forest: [root], goals });
  const source = exportPlan([root], goals);
  expect(source.match(/<!--branchfold:/g)).toHaveLength(1);
  const reopened = importPlan(source.replaceAll('\n', '\r\n'));
  expect(planSignature(reopened.forest, reopened.goals)).toBe(planSignature([root], goals));
  const moved = importPlan('- [ ] Other\n' + source.replace('Send proposal', 'Submit'));
  expect(moved.goals[1].projects).toEqual([moved.forest[1].id]);
  expect(moved.forest[1].title).toBe('Submit');
  expect(importPlan(exportPlan([], [goal('A')])).goals).toEqual([goal('A')]);
  expect(importPlan('~~~\n<!--branchfold-goals:broken-->\n~~~').goals).toEqual([]);
  expect(() => importPlan('<!--branchfold-goals:broken-->')).toThrow();
});

it('creates a shared map, edits connections, reloads and opens the correct workspace even with duplicate IDs', async () => {
  saveForest(localStorage, [root]);
  saveForest(localStorage, [{ ...root, title: 'Exam', done: true }], 'other');
  localStorage.setItem(WORKSPACES_KEY, JSON.stringify({ active: 'main', spaces: [
    { id: 'main', name: 'Research' }, { id: 'other', name: 'Courses' },
  ] }));
  const user = userEvent.setup();
  render(<App />);
  await user.click(button('Goals'));
  expect(screen.queryByText('Draft')).toBeNull();
  expect(screen.getByText('Courses')).toBeTruthy();
  await user.click(button('+ Goal'));
  await user.keyboard('Research skills{Enter}');
  await user.click(button('+ Level'));
  await user.keyboard('Summer research{Enter}');
  await user.click(screen.getByText(/Exam/));
  await user.click(screen.getByText('Send proposal'));
  expect(saved()[1].parents).toEqual([saved()[0].id]);
  expect(saved()[1].projects).toEqual([projectKey('a','other'), projectKey('a','main')]);
  await user.click(button('Rename'));
  await user.clear(screen.getByLabelText('Goal title'));
  await user.keyboard('Internship{Enter}');
  await user.click(button('Delete goal'));
  expect(saved()).toHaveLength(1);
  await user.click(button('Undo'));
  expect(saved()[1].title).toBe('Internship');
  cleanup(); render(<App />);
  await user.click(button('Goals'));
  expect(document.querySelectorAll('.goal-connections path')).toHaveLength(3);
  await user.click(button('Show Exam in task tree'));
  expect(screen.getByRole('treeitem', { selected: true }).getAttribute('aria-label')).toBe('Exam');
  await user.keyboard('m{Shift>}{Enter}{/Shift}');
  expect(saved()[1].projects[0]).not.toEqual(projectKey('a','main'));
  expect(JSON.parse(saved()[1].projects[0])[0]).toBe('main');
  await user.click(button('Undo'));
  expect(saved()[1].projects[0]).toBe(projectKey('a','other'));
  await user.click(button('Redo'));
  expect(JSON.parse(saved()[1].projects[0])[0]).toBe('main');
});

it('keeps newer edits from another tab and refuses to overwrite malformed goal data', async () => {
  const user = userEvent.setup();
  render(<App />);
  await user.click(button('Goals'));
  localStorage.setItem(GOALS_KEY, 'invalid');
  await user.click(button('+ Goal'));
  await user.keyboard('Goal{Enter}');
  expect(screen.getByRole('status').textContent).toContain('Could not save');
  await user.click(button('Task tree'));
  await user.click(button('Goals'));
  expect(screen.getByRole('alert').textContent).toContain('Could not read');
  expect(localStorage.getItem(GOALS_KEY)).toBe('invalid');
});

it('drops membership when a project is indented in Markdown, and previews task-only imports separately', async () => {
  const goals = [goal('Research', 1, [], ['a'])];
  const source = exportPlan([root], goals);
  const indented = importPlan('- [ ] New root\n' + source.replace(/^( *)- /gm, '  $1- '));
  expect(indented.goals[0].projects).toEqual([]);
  expect(indented.forest[0].children[0].metadata).toEqual(root.metadata);
  const user = userEvent.setup();
  render(<App />);
  const file = new File([source], 'goals.md', { type: 'text/markdown' });
  Object.defineProperty(file, 'arrayBuffer', { value: async () => new TextEncoder().encode(source).buffer });
  await user.upload(screen.getByLabelText('Markdown import'), file);
  expect(await screen.findByText(/This imports tasks only/)).toBeTruthy();
  await user.click(button('Import tree'));
  expect(saved()).toEqual([]);
  expect(JSON.parse(localStorage.getItem('branchfold.tree.v1')!).nodes[0].metadata).toEqual(root.metadata);
});

it('allows keyboard linking across three levels and exits to the original outline selection', async () => {
  const user = userEvent.setup();
  saveForest(localStorage, [root]);
  localStorage.setItem(GOALS_KEY, JSON.stringify([goal('A'), goal('B', 2), goal('C', 3, ['B'])]));
  render(<App />);
  await user.click(button('Goals'));
  await user.click(screen.getByText('A'));
  await user.click(button('Connect'));
  screen.getByText('B').focus();
  await user.keyboard('{Enter}');
  expect(saved()[1].parents).toEqual(['A']);
  await user.keyboard('{Control>}z{/Control}');
  expect(saved()[1].parents).toEqual([]);
  await user.keyboard('{Control>}{Shift>}z{/Shift}{/Control}');
  expect(saved()[1].parents).toEqual(['A']);
  await user.click(button('Task tree'));
  expect(document.activeElement?.getAttribute('aria-label')).toBe('Draft');
});
