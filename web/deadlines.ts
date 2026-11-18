import type { Forest, TaskNode } from './tree';

export function validDeadline(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}
export function localDate(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}
// Calendar days, not elapsed local hours: DST cannot shift a deadline.
export const calendarDay = (date: string) => Date.parse(`${date}T12:00:00Z`) / 86400000;
export function deadlineWaves(forest: Forest, visible: TaskNode[], today = localDate()) {
  const rows = new Set(visible.map(node => node.id));
  const waves: { id: string; title: string; date: string; days: number; rows: string[]; position: number }[] = [];
  function visit(node: TaskNode): string[] {
    const affected = [node.id, ...node.children.flatMap(visit)].filter(id => rows.has(id));
    if (node.deadline && affected.length) waves.push({ id: node.id, title: node.title, date: node.deadline, days: calendarDay(node.deadline) - calendarDay(today), rows: affected, position: 0 });
    return affected;
  }
  forest.forEach(visit);
  const range = Math.max(1, ...waves.map(wave => wave.days));
  return waves.map(wave => ({ ...wave, position: Math.max(0, wave.days) / range }));
}
