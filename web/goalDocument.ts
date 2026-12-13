import { readGoals, type Goal } from './goals';
import { exportMarkdown, importMarkdown, treeSignature } from './markdown';
import { parseForest, serializeForest, type Forest } from './tree';

export function serializePlan(forest: Forest, goals: Goal[]) {
  return goals.length ? JSON.stringify({ version: 1, nodes: forest, goals }, null, 2) : serializeForest(forest);
}

export function parsePlan(raw: string) {
  const forest = parseForest(raw);
  const { goals = [] } = JSON.parse(raw);
  return { forest, goals: readGoals(goals) };
}

// Markdown task IDs are transient. Put membership on the root line so a
// project can be renamed or reordered in a text editor without losing edges.
function annotate(forest: Forest, goals: Goal[]) {
  const definitions = goals.map(({ projects: _projects, ...definition }) => definition);
  const nodes = forest.map(node => {
    const goalIds = goals.filter(goal => goal.projects.includes(node.id)).map(g => g.id);
    return goalIds.length ? { ...node, metadata: { ...node.metadata, goalIds } } : node;
  });
  return { nodes, definitions };
}

export function planSignature(forest: Forest, goals: Goal[]) {
  const { nodes, definitions } = annotate(forest, goals);
  return JSON.stringify([treeSignature(nodes), definitions]);
}

export function exportPlan(forest: Forest, goals: Goal[]) {
  if (!goals.length) return exportMarkdown(forest);
  if (forest.some(node => node.metadata && 'goalIds' in node.metadata)) throw new Error('Invalid goal map.');
  const { nodes, definitions } = annotate(forest, goals);
  const data = JSON.stringify(definitions).replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
  return exportMarkdown(nodes) + '\n<!--branchfold-goals:' + data + '-->\n';
}

export function importPlan(source: string) {
  const annotations: string[] = [];
  const forest = importMarkdown(source, annotations);
  if (!annotations.length) return { forest, goals: [] as Goal[] };
  if (annotations.length !== 1) throw new Error('Invalid goal map.');
  const data = JSON.parse(annotations[0]);
  if (!Array.isArray(data)) throw new Error('Invalid goal map.');
  const goals = readGoals(data.map((goal: Goal) => ({ ...goal, projects: [] })));
  const roots = new Set(forest);
  // A project indented in a text editor no longer qualifies for membership.
  const pending = [...forest].reverse();
  while (pending.length) {
    const node = pending.pop()!;
    for (const child of node.children) pending.push(child);
    if (!node.metadata || !('goalIds' in node.metadata)) continue;
    const { goalIds, ...other } = node.metadata;
    if (!Array.isArray(goalIds) || goalIds.some(id => !goals.some(g => g.id === id))) throw new Error('Invalid goal map.');
    if (roots.has(node)) for (const goal of goals) if (goalIds.includes(goal.id)) goal.projects.push(node.id);
    if (Object.keys(other).length) node.metadata = other;
    else delete node.metadata;
  }
  return { forest, goals: readGoals(goals) };
}
