import type { Forest } from './tree';

// Document order, with descendants included once through their selected ancestor.
export function selectedRoots(forest: Forest, selected: ReadonlySet<string>): Forest {
  return forest.flatMap(node => selected.has(node.id) ? [node] : selectedRoots(node.children, selected));
}

export function selectionRange(visible: readonly { id: string }[], anchor: string | null, target: string): Set<string> {
  const start = visible.findIndex(node => node.id === anchor);
  const end = visible.findIndex(node => node.id === target);
  if (start < 0 || end < 0) return new Set([target]);
  return new Set(visible.slice(Math.min(start, end), Math.max(start, end) + 1).map(node => node.id));
}
