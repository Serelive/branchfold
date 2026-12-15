import { updateNode, type Forest, type TaskNode } from './tree';

export function localDay(now = new Date()) {
  return [now.getFullYear().toString().padStart(4, '0'), ...[now.getMonth() + 1, now.getDate()].map(n => String(n).padStart(2, '0'))].join('-');
}

// ISO day keys use the local calendar. UTC arithmetic keeps adjacent days
// consecutive across daylight-saving changes.
export function validDay(day: unknown): day is string {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day) || day.startsWith('0000')) return false;
  const date = new Date(day);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day;
}

export function offsetDay(day: string, count: number) {
  const date = new Date(day);
  date.setUTCDate(date.getUTCDate() + count);
  if (date.getUTCFullYear() < 1) return '0001-01-01';
  if (date.getUTCFullYear() > 9999) return '9999-12-31';
  return date.toISOString().slice(0, 10);
}

export function queueDate(node: TaskNode) {
  const day = node.metadata?.queueDate;
  return validDay(day) ? day : undefined;
}

export function normalizeQueueTag(value: string) {
  return value.trim().replace(/^(?:#\s*)+/, '');
}

export function queueTag(node: TaskNode) {
  const value = node.metadata?.queueTag;
  return typeof value === 'string' ? normalizeQueueTag(value) : '';
}

export function setQueueTag(node: TaskNode, value: string): TaskNode {
  const { metadata, ...rest } = node;
  const fields = { ...metadata };
  const tag = normalizeQueueTag(value);
  if (tag) fields.queueTag = tag;
  else delete fields.queueTag;
  return Object.keys(fields).length ? { ...rest, metadata: fields } : rest;
}

// Share the current path until a node adds a new tag. Siblings never mutate it.
export function queueTags(node: TaskNode, inherited: readonly string[] = []) {
  const tag = queueTag(node);
  return tag && !inherited.includes(tag) ? [...inherited, tag] : inherited;
}

export type QueueSource = { id?: string; name?: string; forest: Forest };
export type QueueEntry = { source: QueueSource; node: TaskNode; tags?: readonly string[] };

export function groupByDay(sources: QueueSource[]) {
  const groups = new Map<string, QueueEntry[]>();
  for (const source of sources) {
    const visit = (node: TaskNode, inherited?: readonly string[]) => {
      const tags = queueTags(node, inherited);
      const day = queueDate(node);
      if (day) {
        if (!groups.has(day)) groups.set(day, []);
        groups.get(day)!.push({ source, node, tags });
      }
      for (const child of node.children) visit(child, tags);
    };
    for (const root of source.forest) visit(root);
  }
  for (const entries of groups.values()) entries.sort((a, b) => order(a) - order(b));
  return groups;
}

export type QueueTarget = { day: string; slot?: number };
export type QueueChanges = Map<QueueSource, Forest>;

function order(entry: QueueEntry) {
  const rank = entry.node.metadata?.queueOrder;
  return typeof rank === 'number' && Number.isFinite(rank) ? rank : 0;
}

// A slot is the gap before a row, measured before removing the dragged items.
// Usually only those items need a new position. Imported or copied tasks can
// share ranks, so space out the day again if there is no representable gap.
export function placeInQueue(entries: QueueEntry[], siblings: QueueEntry[], target?: QueueTarget): QueueChanges {
  const changes: QueueChanges = new Map();
  function set({ source, node }: QueueEntry, rank?: number) {
    const fields = { ...node.metadata };
    if (target) {
      fields.queueDate = target.day;
      fields.queueOrder = rank;
    } else {
      delete fields.queueDate;
      delete fields.queueOrder;
    }
    changes.set(source, updateNode(changes.get(source) ?? source.forest, node.id, current => {
      const { metadata, ...rest } = current;
      return Object.keys(fields).length ? { ...rest, metadata: fields } : rest;
    }));
  }
  if (!target) {
    for (const entry of entries) if (queueDate(entry.node)) set(entry);
    return changes;
  }
  if (!validDay(target.day) || !entries.length) return changes;
  const moving = new Set(entries.map(item => item.node));
  const keep = (entry: QueueEntry) => !moving.has(entry.node);
  const slot = target.slot ?? siblings.length;
  const before = siblings.slice(0, slot).filter(keep);
  const after = siblings.slice(slot).filter(keep);
  const result = [...before, ...entries, ...after];
  if (result.length === siblings.length && result.every((entry, i) => entry.node === siblings[i].node)) return changes;
  const left = before.length ? order(before.at(-1)!) : after.length ? order(after[0]) - entries.length - 1 : 0;
  const step = after.length ? (order(after[0]) - left) / (entries.length + 1) : 1;
  const ranks = entries.map((_, i) => left + step * (i + 1));
  if (ranks.some((rank, i) => !Number.isFinite(rank) || rank <= (ranks[i - 1] ?? left)) ||
      (after.length && ranks.at(-1)! >= order(after[0]))) {
    result.forEach((entry, i) => { if (order(entry) !== i + 1 || queueDate(entry.node) !== target.day) set(entry, i + 1); });
  } else entries.forEach((entry, i) => set(entry, ranks[i]));
  return changes;
}
