import { completedBranches } from './outlineOperations';
import { selectedRoots } from './selection';
import { loadForest, loadWorkspaces, workspaceKey, STORAGE_KEY, type Workspaces } from './storage';
import { deleteNode, findNode, serializeForest, visibleNodes, type Forest } from './tree';

export type Snapshot = {
  forest: Forest;
  viewRootId: string | null;
  collapsed: Set<string>;
  selectedId: string | null;
  selectedIds: Set<string>;
  selectionAnchor: string | null;
};
type Move = { from: string; to: string };
export type HistoryEntry = Snapshot & { move?: Move };
export type Session = {
  current: Snapshot;
  past: HistoryEntry[];
  future: HistoryEntry[];
  display?: { directoryGuides: boolean; leafDrawings: boolean; uncheckedBars: boolean; expandedBars: boolean; ancestorTitles: boolean };
};

function select(forest: Forest, ids: string[], collapsed: Set<string>, viewRootId: string | null = null): Snapshot {
  const selectedId = ids[0] ?? null;
  return { forest, collapsed, viewRootId, selectedId, selectedIds: new Set(ids), selectionAnchor: selectedId };
}

function openSession(forest: Forest): Session {
  const collapsed = completedBranches(forest);
  const first = visibleNodes(forest, collapsed).find(n => !n.done && !n.children.length) ?? forest[0];
  return { current: select(forest, first ? [first.id] : [], collapsed), past: [], future: [] };
}

// Write the receiving side first. A failed second write leaves the original in
// place, and we can roll the receiving side back to its exact previous bytes.
function savePair(index: Workspaces, from: string, source: Session, to: string, target: Session, before: Forest, other: Forest) {
  const { spaces } = loadWorkspaces(localStorage);
  if (from === to || !spaces.some(s => s.id === to) || JSON.stringify(spaces) !== JSON.stringify(index.spaces) ||
      serializeForest(loadForest(localStorage, from)) !== serializeForest(before) ||
      serializeForest(loadForest(localStorage, to)) !== serializeForest(other)) {
    throw new Error('Workspace changed.');
  }
  const key = workspaceKey(STORAGE_KEY, to);
  const original = localStorage.getItem(key);
  const received = serializeForest(target.current.forest);
  localStorage.setItem(key, received);
  try {
    localStorage.setItem(workspaceKey(STORAGE_KEY, from), serializeForest(source.current.forest));
  } catch (error) {
    if (localStorage.getItem(key) === received) {
      if (original === null) localStorage.removeItem(key);
      else localStorage.setItem(key, original);
    }
    throw error;
  }
}

export function moveAcross(index: Workspaces, sessions: Map<string, Session>, source: Session, to: string, ids: Set<string>): Session {
  const from = index.active;
  const { forest, viewRootId, collapsed } = source.current;
  const roots = selectedRoots(forest, ids);
  if (!roots.length || !index.spaces.some(s => s.id === to)) throw new Error('Invalid move.');
  const existing = loadForest(localStorage, to);
  const cached = sessions.get(to);
  const target = cached && serializeForest(cached.current.forest) === serializeForest(existing) ? cached : openSession(existing);
  const used = new Set(visibleNodes(existing, new Set()).map(node => node.id));
  // Two workspaces can contain the same imported JSON IDs.
  const unique = (nodes: Forest): Forest => nodes.map(node => ({
    ...node, id: used.has(node.id) ? crypto.randomUUID() : node.id, children: unique(node.children),
  }));
  const incoming = unique(roots);
  const remaining = roots.reduce((tree, root) => deleteNode(tree, root.id), forest);
  const scope = viewRootId ? findNode(remaining, viewRootId) : null;
  const visible = visibleNodes(scope ? [scope] : remaining, collapsed);
  const oldScope = viewRootId ? findNode(forest, viewRootId) : null;
  const position = visibleNodes(oldScope ? [oldScope] : forest, collapsed).findIndex(n => n.id === roots[0].id);
  const next = visible[position] ?? visible.at(-1);
  const move = { from, to };
  const record = (session: Session, current: Snapshot): Session => ({
    ...session, current, past: [...session.past, { ...session.current, move }].slice(-100), future: [],
  });
  const left = record(source, select(remaining, next ? [next.id] : [], collapsed, scope?.id ?? null));
  const right = record(target, select([...existing, ...incoming], incoming.map(n => n.id),
    new Set([...target.current.collapsed, ...completedBranches(incoming)])));
  savePair(index, from, left, to, right, forest, existing);
  sessions.set(to, right);
  return left;
}

export function stepHistory(session: Session, direction: 'undo' | 'redo'): Session {
  const { past, future, current } = session;
  const undo = direction === 'undo';
  const { move, ...next } = (undo ? past : future).at(-1)!;
  const inverse = { ...current, move };
  return { ...session, current: next,
    past: undo ? past.slice(0, -1) : [...past, inverse].slice(-100),
    future: undo ? [...future, inverse] : future.slice(0, -1) };
}

// Matching entries share one move object within this tab. Never rewind over
// later edits in the other workspace, even when its task IDs still match.
export function restoreMove(index: Workspaces, sessions: Map<string, Session>, current: Session, direction: 'undo' | 'redo'): Session {
  const stack = direction === 'undo' ? 'past' : 'future';
  const move = current[stack].at(-1)!.move!;
  const from = direction === 'undo' ? move.to : move.from;
  const to = direction === 'undo' ? move.from : move.to;
  const sending = index.active === from;
  const otherId = sending ? to : from;
  const other = sessions.get(otherId);
  if (!other || other[stack].at(-1)?.move !== move) throw new Error('History changed.');
  const left = sending ? current : other;
  const right = sending ? other : current;
  const source = stepHistory(left, direction);
  const target = stepHistory(right, direction);
  savePair(index, from, source, to, target, left.current.forest, right.current.forest);
  sessions.set(otherId, sending ? target : source);
  return sending ? source : target;
}
