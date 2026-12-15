import { readGraph, type Goal, type Graph, type Layout, type Placement } from './goals';
import { encodeMetadata, exportMarkdown, importMarkdown, treeSignature } from './markdown';
import { parseForest, serializeForest, type Forest } from './tree';

export function serializePlan(forest: Forest, goals: Goal[], layout?: Layout) {
  return goals.length || layout ? JSON.stringify({ version: 1, nodes: forest, goals, layout }, null, 2) : serializeForest(forest);
}

export function parsePlan(raw: string) {
  const forest = parseForest(raw);
  const { goals = [], layout } = JSON.parse(raw);
  return { forest, ...readGraph(goals, layout) };
}

// Markdown task IDs are transient. Keep membership and custom positions on the
// root line so text-editor renames and reordering preserve the map.
function annotate(forest: Forest, goals: Goal[], layout?: Layout) {
  const definitions = goals.map(({ projects: _projects, ...definition }) => definition);
  const positions = new Map(layout?.positions.map(p => [p.key, p]));
  const nodes = forest.map(node => {
    const goalIds = goals.filter(goal => goal.projects.includes(node.id)).map(g => g.id);
    const position = positions.get(node.id);
    if (!goalIds.length && !position) return node;
    return { ...node, metadata: { ...node.metadata,
      ...(goalIds.length ? { goalIds } : {}),
      ...(position ? { goalPosition: [position.level, position.index] } : {}),
    } };
  });
  return { nodes, definitions: layout ? { goals: definitions, depth: layout.depth, home: layout.home } : definitions };
}

export function planSignature(forest: Forest, goals: Goal[], layout?: Layout) {
  const { nodes, definitions } = annotate(forest, goals, layout);
  return JSON.stringify([treeSignature(nodes), definitions]);
}

export function exportPlan(forest: Forest, goals: Goal[], layout?: Layout, write = exportMarkdown) {
  if (!goals.length && !layout) return write(forest);
  if (forest.some(node => node.metadata && ('goalIds' in node.metadata || 'goalPosition' in node.metadata))) throw new Error('Invalid goal map.');
  const { nodes, definitions } = annotate(forest, goals, layout);
  return write(nodes) + '\n<!--branchfold-goals:' + encodeMetadata(definitions) + '-->\n';
}

export function isWorkspaceBackup(source: string) {
  return source.trimStart().startsWith('<!--branchfold-workspaces:');
}

export function importPlan(source: string): Graph & { forest: Forest } {
  if (isWorkspaceBackup(source)) throw new Error('Restore this workspace backup in the browser.');
  const annotations: string[] = [];
  const forest = importMarkdown(source, annotations);
  if (!annotations.length) return { forest, goals: [] };
  if (annotations.length !== 1) throw new Error('Invalid goal map.');
  const data = JSON.parse(annotations[0]);
  const definitions = Array.isArray(data) ? data : data?.goals;
  if (!Array.isArray(definitions)) throw new Error('Invalid goal map.');
  const positions: Placement[] = [];
  const layout = Array.isArray(data) ? undefined : { home: data.home, depth: data.depth, positions };
  const { goals } = readGraph(definitions.map(goal => ({ ...goal, projects: [] })), layout);
  const roots = new Set(forest);
  const pending = [...forest].reverse();
  while (pending.length) {
    const node = pending.pop()!;
    for (const child of node.children) pending.push(child);
    if (!node.metadata || !('goalIds' in node.metadata || 'goalPosition' in node.metadata)) continue;
    const { goalIds = [], goalPosition, ...other } = node.metadata;
    if (!Array.isArray(goalIds) || goalIds.some(id => !goals.some(g => g.id === id))) throw new Error('Invalid goal map.');
    if (roots.has(node)) {
      for (const goal of goals) if (goalIds.includes(goal.id)) goal.projects.push(node.id);
      if (goalPosition !== undefined) {
        if (!layout || !Array.isArray(goalPosition) || goalPosition.length !== 2) throw new Error('Invalid goal map.');
        positions.push({ key: node.id, level: goalPosition[0], index: goalPosition[1] });
      }
    }
    if (Object.keys(other).length) node.metadata = other;
    else delete node.metadata;
  }
  return { forest, ...readGraph(goals, layout) };
}
