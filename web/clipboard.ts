import { appendForest, importMarkdown } from './markdown';
import { nodeLocation, parseForest, updateNode, type Forest } from './tree';

export const TREE_CLIPBOARD_TYPE = 'application/x-branchfold+json';

export function readClipboardTree(json: string, text: string): Forest {
  const source = json || text;
  if (new TextEncoder().encode(source).length > 2 * 1024 * 1024) throw new Error('Clipboard exceeds the 2 MB limit.');
  const nodes = json ? parseForest(json) : importMarkdown(text);
  if (!nodes.length) throw new Error('Clipboard contains no checklist tasks.');
  return nodes;
}

// Fresh IDs make repeated pastes and pasting into the original subtree safe.
export function pasteTree(forest: Forest, incoming: Forest, afterId: string | null): { forest: Forest; id: string } {
  const copies = appendForest([], incoming);
  const location = afterId ? nodeLocation(forest, afterId) : undefined;
  if (!copies.length || (afterId && !location)) throw new Error('Paste target is no longer available.');
  if (!location) return { forest: [...forest, ...copies], id: copies[0].id };
  const siblings = [...location.siblings.slice(0, location.index + 1), ...copies, ...location.siblings.slice(location.index + 1)];
  return {
    forest: location.parentId === null ? siblings : updateNode(forest, location.parentId, parent => ({ ...parent, children: siblings })),
    id: copies[0].id,
  };
}
