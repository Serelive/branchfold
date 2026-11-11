import { appendForest, importMarkdown } from './markdown';
import { selectedRoots } from './selection';
import { deleteNode, findNode, nodeLocation, parseForest, updateNode, type Forest } from './tree';

export const TREE_CLIPBOARD_TYPE = 'application/x-branchfold+json';

export function readClipboardTree(json: string, text: string): Forest {
  const source = json || text;
  if (new TextEncoder().encode(source).length > 2 * 1024 * 1024) throw new Error('Clipboard exceeds the 2 MB limit.');
  const nodes = json ? parseForest(json) : importMarkdown(text);
  if (!nodes.length) throw new Error('Clipboard contains no checklist tasks.');
  return nodes;
}

// Fresh IDs make repeated pastes and pasting into the original subtree safe.
export function pasteTree(forest: Forest, incoming: Forest, afterId: string | null): { forest: Forest; id: string; ids: string[] } {
  const copies = appendForest([], incoming);
  const location = afterId ? nodeLocation(forest, afterId) : undefined;
  if (!copies.length || (afterId && !location)) throw new Error('Paste target is no longer available.');
  if (!location) return { forest: [...forest, ...copies], id: copies[0].id, ids: copies.map(node => node.id) };
  const siblings = [...location.siblings.slice(0, location.index + 1), ...copies, ...location.siblings.slice(location.index + 1)];
  return {
    forest: location.parentId === null ? siblings : updateNode(forest, location.parentId, parent => ({ ...parent, children: siblings })),
    id: copies[0].id, ids: copies.map(node => node.id),
  };
}

// Complete a local pending cut as one move, retaining IDs and subtree contents.
export function moveSelection(forest: Forest, ids: ReadonlySet<string>, afterId: string | null): { forest: Forest; id: string; ids: string[] } {
  const nodes = selectedRoots(forest, ids);
  if (!nodes.length || nodes.length !== ids.size) throw new Error('Cut selection is no longer available.');
  if (afterId && nodes.some(node => node.id === afterId || findNode(node.children, afterId))) {
    throw new Error('Choose a paste target outside the cut subtrees.');
  }
  const remaining = nodes.reduce((tree, node) => deleteNode(tree, node.id), forest);
  const location = afterId ? nodeLocation(remaining, afterId) : undefined;
  if (afterId && !location) throw new Error('Paste target is no longer available.');
  const siblings = location
    ? [...location.siblings.slice(0, location.index + 1), ...nodes, ...location.siblings.slice(location.index + 1)]
    : [...remaining, ...nodes];
  return {
    forest: location?.parentId ? updateNode(remaining, location.parentId, parent => ({ ...parent, children: siblings })) : siblings,
    id: nodes[0].id, ids: nodes.map(node => node.id),
  };
}
export const CUT_CLIPBOARD_TYPE = 'application/x-branchfold-cut';
