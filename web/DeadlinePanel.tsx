import { useLayoutEffect, useRef, useState, useEffect, type ReactNode } from 'react';
import { deadlineWaves, localDate } from './deadlines';
import type { Forest, TaskNode } from './tree';
import { useUI } from './preferences';

export default function DeadlinePanel({ forest, visible, enabled, children }: { forest: Forest; visible: TaskNode[]; enabled: boolean; children: ReactNode }) {
  const { t } = useUI();
  const tree = useRef<HTMLDivElement>(null);
  const [centers, setCenters] = useState<Record<string, number>>({});
  const [today, setToday] = useState(localDate);
  useEffect(() => { const timer = setInterval(() => setToday(localDate()), 30000); return () => clearInterval(timer); }, []);
  useLayoutEffect(() => {
    if (!enabled || !tree.current) return;
    const measure = () => {
      const top = tree.current!.getBoundingClientRect().top;
      const next: Record<string, number> = {};
      tree.current!.querySelectorAll<HTMLElement>('[data-row-id]').forEach(row => { const rect = row.getBoundingClientRect(); next[row.dataset.rowId!] = rect.top + rect.height / 2 - top; });
      setCenters(current => JSON.stringify(current) === JSON.stringify(next) ? current : next);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(tree.current);
    tree.current.querySelectorAll('[data-row-id]').forEach(row => observer.observe(row));
    window.addEventListener('resize', measure);
    return () => { observer.disconnect(); window.removeEventListener('resize', measure); };
  }, [enabled, visible]);
  const waves = deadlineWaves(forest, visible, today);
  function separation(waveId: string, rowId: string, position: number) {
    const overlapping = waves.filter(wave => wave.position === position && wave.rows.includes(rowId));
    return overlapping.length <= 1 ? 0 : (overlapping.findIndex(wave => wave.id === waveId) / (overlapping.length - 1) - .5) * 14;
  }
  return <div className={`deadline-layout ${enabled ? 'deadline-enabled' : ''}`}>
    <div className="deadline-tree" ref={tree}>{children}</div>
    {enabled && <aside className="deadline-panel" aria-label={t('Deadline waves')}>
      <div className="deadline-scale"><span>{t('Today / overdue')}</span><span>{waves.length ? waves.reduce((max, wave) => wave.date > max ? wave.date : max, today) : t('Future')}</span></div>
      {!waves.length && <p className="deadline-empty">{t('Assign a deadline in a task’s action panel.')}</p>}
      {waves.map((wave, index) => <div key={wave.id} className="deadline-wave" data-wave-id={wave.id} data-date={wave.date} role="group" aria-label={`${wave.title}: ${wave.date}`}>
        {wave.rows.map((id, rowIndex) => centers[id] === undefined ? null : <button key={id} data-wave-row={id} type="button" className={`flame-segment ${wave.days < 0 ? 'overdue' : ''}`}
          style={{ left: `calc(20px + (100% - 64px) * ${wave.position})`, top: centers[id] + separation(wave.id, id, wave.position), zIndex: index + 1 }}
          title={`${wave.title} · ${wave.date} · ${wave.days < 0 ? t('Overdue') : wave.days === 0 ? t('Due today') : `${wave.days} ${t('days')}`}`}
          aria-label={`${wave.title} · ${wave.date} · ${wave.days < 0 ? t('Overdue') : wave.days === 0 ? t('Due today') : `${wave.days} ${t('days')}`}`}>
          <svg viewBox="0 0 30 32" aria-hidden="true"><path d="M26 25C30 18 24 10 17 9c2 4 0 6-3 5C9 12 7 7 3 8c3 4 0 7 1 11 1 7 7 10 13 10 4 0 7-1 9-4Z"/><path className="flame-core" d="M23 24c-1-5-7-3-10-7 0 5 4 9 10 7"/></svg>
          {rowIndex === 0 && <span className="wave-label">{wave.days < 0 ? '! ' : ''}{wave.date.slice(5)}</span>}
        </button>)}
      </div>)}
    </aside>}
  </div>;
}
