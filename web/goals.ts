import type { Forest } from './tree';

export type Goal = {
  id: string;
  title: string;
  level: number;
  parents: string[];
  projects: string[];
};
export const GOALS_KEY = 'branchfold.goals.v1';

// Imported backups can have identical task IDs in different browser workspaces.
export const projectKey = (id: string, workspace?: string) => workspace === undefined ? id : JSON.stringify([workspace, id]);

export function projectRoots(sources: { id?: string; name?: string; forest: Forest }[]) {
  return sources.flatMap(source => source.forest.map(node => ({
    key: projectKey(node.id, source.id), workspace: source.id, name: source.name,
    id: node.id, title: node.title, done: node.done,
  })));
}

function ids(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(id => typeof id === 'string' && id) && new Set(value).size === value.length;
}

export function readGoals(value: unknown): Goal[] {
  const invalid = new Error('Invalid goal map.');
  if (!Array.isArray(value)) throw invalid;
  const index = new Map<string, Goal>();
  for (const goal of value) {
    if (!goal || typeof goal.id !== 'string' || !goal.id || index.has(goal.id) ||
        typeof goal.title !== 'string' || !goal.title.trim() || !Number.isSafeInteger(goal.level) ||
        goal.level < 1 || !ids(goal.parents) || !ids(goal.projects)) throw invalid;
    index.set(goal.id, goal);
  }
  const levels = new Set(value.map(g => g.level));
  for (const goal of index.values()) {
    if (goal.level > levels.size) throw invalid;
    for (const id of goal.parents) {
      const parent = index.get(id);
      if (!parent || parent.level + 1 !== goal.level || parent.projects.length) throw invalid;
    }
  }
  return value;
}

export function loadGoals(raw: string | null) {
  return raw === null ? [] : readGoals(JSON.parse(raw));
}

export function removeGoal(goals: Goal[], removed: Goal) {
  const rest = goals.filter(g => g !== removed);
  const closeGap = !rest.some(g => g.level === removed.level);
  return rest.map(g => ({ ...g, level: closeGap && g.level > removed.level ? g.level - 1 : g.level,
    parents: g.parents.filter(id => id !== removed.id) }));
}

const toggle = (ids: string[], id: string) => ids.includes(id) ? ids.filter(key => key !== id) : [...ids, id];

export function connectGoals(goals: Goal[], a: Goal, b: Goal) {
  const [parent, child] = a.level < b.level ? [a, b] : [b, a];
  if (child.level !== parent.level + 1 || parent.projects.length || !goals.includes(parent)) return goals;
  return goals.map(g => g === child ? { ...g, parents: toggle(g.parents, parent.id) } : g);
}

export function connectProject(goals: Goal[], goal: Goal, key: string, roots: Set<string>) {
  if (!roots.has(key) || goals.some(g => g.parents.includes(goal.id))) return goals;
  return goals.map(g => g === goal ? { ...g, projects: toggle(g.projects, key) } : g);
}
