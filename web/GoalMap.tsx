import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { connectGoals, connectProject, GOALS_KEY, loadGoals, projectRoots, removeGoal, type Goal } from './goals';
import { useUI } from './preferences';
import EditorIcon from './EditorIcon';
import './goals.css';

type Props = {
  sources: Parameters<typeof projectRoots>[0];
  unavailable: string[];
  initial?: Goal[];
  onChange?: (goals: Goal[]) => void;
  onReveal: (id: string, workspace?: string) => void;
  onClose: () => void;
};

type Edge = { from: string; to: string; skip: boolean };

// Use real card positions so line endpoints follow wrapping, zoom and translations.
function Connections({ edges, selected }: { edges: Edge[]; selected?: string }) {
  const svg = useRef<SVGSVGElement>(null);
  const [paths, setPaths] = useState<string[]>([]);
  useLayoutEffect(() => {
    const canvas = svg.current!.parentElement!;
    const cards = Array.from(canvas.querySelectorAll<HTMLElement>('[data-vertex]'));
    const draw = () => {
      const rects = new Map(cards.map(card => [card.dataset.vertex, card.getBoundingClientRect()]));
      const origin = canvas.getBoundingClientRect();
      let lane = 0;
      setPaths(edges.map(({ from, to, skip }) => {
        const a = rects.get(from)!, b = rects.get(to)!;
        const x = a.right - origin.left, y = a.top + a.height / 2 - origin.top;
        const u = b.left - origin.left, v = b.top + b.height / 2 - origin.top;
        const mid = (x + u) / 2;
        if (!skip) return `M${x},${y} C${mid},${y} ${mid},${v} ${u},${v}`;
        // Earlier terminal goals bypass deeper columns below the cards.
        const bottom = origin.height - 14 - lane++ * 5;
        return `M${x},${y} C${x+38},${y} ${x+6},${bottom} ${x+44},${bottom} H${u-44} C${u-6},${bottom} ${u-38},${v} ${u},${v}`;
      }));
    };
    draw();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    cards.forEach(card => observer.observe(card));
    return () => observer.disconnect();
  }, [edges]);
  return <svg ref={svg} className="goal-connections" aria-hidden="true">
    {edges.map(({ from, to }, i) => <path key={i} d={paths[i]} className={selected === from || selected === to ? 'linked' : ''} />)}
  </svg>;
}

function start(initial?: Goal[]) {
  try {
    const raw = initial ? null : localStorage.getItem(GOALS_KEY);
    return { raw, goals: initial ?? loadGoals(raw) };
  } catch { return null; }
}

export default function GoalMap({ sources, unavailable, initial, onChange, onReveal, onClose }: Props) {
  const { t } = useUI();
  const [map, setMap] = useState(() => start(initial));
  const [past, setPast] = useState<Goal[][]>([]);
  const [future, setFuture] = useState<Goal[][]>([]);
  const [selected, select] = useState<string>();
  const [editing, edit] = useState<{ level: number; id?: string; title: string }>();
  const [message, setMessage] = useState('');
  const [linking, link] = useState<string>();
  const panel = useRef<HTMLElement>(null);
  const guide = useRef<SVGLineElement>(null);
  const drag = useRef<{ x: number; y: number; active: boolean } | null>(null);
  useLayoutEffect(() => { panel.current?.focus(); }, []);
  const goals = map?.goals ?? [];
  const projects = projectRoots(sources);
  const roots = new Set(projects.map(p => p.key));
  const depth = goals.reduce((max, g) => Math.max(max, g.level), 1);
  const current = goals.find(goal => goal.id === selected);
  const branches = new Set(goals.flatMap(g => g.parents));
  const edges = goals.flatMap(g => [
    ...g.parents.map(id => ({ from: 'g'+id, to: 'g'+g.id, skip: false })),
    ...g.projects.filter(key => roots.has(key)).map(key => ({ from: 'g'+g.id, to: 'p'+key, skip: g.level < depth })),
  ]);
  const selectedKey = current && 'g' + current.id;
  const related = new Set(edges.flatMap(e => e.from === selectedKey ? [e.to] : e.to === selectedKey ? [e.from] : []));

  useLayoutEffect(() => {
    if (editing) return;
    const cards = panel.current?.querySelectorAll<HTMLButtonElement>('.goal-row [data-vertex]');
    const card = Array.from(cards ?? []).find(el => el.dataset.vertex === 'g' + selected);
    if (!document.activeElement || document.activeElement === document.body) (card ?? panel.current)?.focus();
  }, [editing, selected, map]);

  function change(next: Goal[], direction?: 'undo' | 'redo') {
    if (!map || next === goals) return;
    let raw = map.raw;
    if (onChange) onChange(next);
    else if (!initial) try {
      if (localStorage.getItem(GOALS_KEY) !== raw) throw new Error();
      raw = JSON.stringify(next);
      localStorage.setItem(GOALS_KEY, raw);
    } catch {
      setMessage('Could not save the map. Check browser storage and reopen Goals.'); return;
    }
    setMap({ goals: next, raw });
    setPast(direction === 'undo' ? past.slice(0, -1) : [...past, goals].slice(-100));
    setFuture(direction === 'undo' ? [...future, goals] : direction === 'redo' ? future.slice(0, -1) : []);
    edit(undefined); link(undefined); setMessage('');
  }
  function submit() {
    const title = editing?.title.trim();
    if (!editing || !title) return;
    const id = editing.id ?? crypto.randomUUID();
    const parents = current && current.level + 1 === editing.level && !current.projects.length ? [current.id] : [];
    change(editing.id ? goals.map(g => g.id === id ? { ...g, title } : g)
      : [...goals, { id, level: editing.level, title, projects: [], parents }]);
    select(id);
  }
  function target(source: Goal, vertex: string) {
    select(source.id); link(undefined);
    if (vertex.startsWith('p')) {
      if (branches.has(source.id)) { setMessage('Connect projects to the last goal on a path.'); return; }
      change(connectProject(goals, source, vertex.slice(1), roots));
    } else {
      const other = goals.find(g => 'g'+g.id === vertex);
      if (!other || other === source) return;
      if (Math.abs(source.level - other.level) !== 1) { setMessage('Choose a goal in a neighboring level.'); return; }
      const next = connectGoals(goals, source, other);
      if (next === goals) { setMessage('Disconnect the projects before adding a lower goal.'); return; }
      change(next);
    }
  }
  function pointerMove(event: PointerEvent, g: Goal) {
    const start = drag.current;
    if (!start || Math.hypot(start.x - event.clientX, start.y - event.clientY) < 6) return;
    if (!start.active) {
      start.active = true;
      select(g.id); link(g.id); setMessage('');
    }
    const line = guide.current!;
    const box = event.currentTarget.getBoundingClientRect();
    line.setAttribute('x1', String(event.clientX < box.left ? box.left : box.right));
    line.setAttribute('y1', String(box.top + box.height / 2));
    line.setAttribute('x2', String(event.clientX));
    line.setAttribute('y2', String(event.clientY));
    line.style.visibility = 'visible';
  }
  function pointerUp(event: PointerEvent, g: Goal) {
    if (!drag.current?.active) { drag.current = null; return; }
    guide.current!.style.visibility = 'hidden';
    const hit = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-vertex]');
    link(undefined);
    if (hit?.dataset.vertex) target(g, hit.dataset.vertex);
    // A captured pointer may dispatch a click back on the source after drop.
    setTimeout(() => { drag.current = null; }, 0);
  }
  function cancel() {
    if (drag.current?.active) { drag.current = null; link(undefined); guide.current!.style.visibility = 'hidden'; }
    else if (editing) edit(undefined);
    else if (linking) link(undefined);
    else if (current) select(undefined);
    else onClose();
    setMessage('');
  }

  if (!map) return <p role="alert" className="warning">{t('Could not read the goal map. Stored data is unchanged.')}</p>;
  const form = <form className="goal-form" onSubmit={e => { e.preventDefault(); submit(); }}>
    <input autoFocus aria-label={t('Goal title')} placeholder={t('Goal title')} value={editing?.title ?? ''}
      onKeyDown={e => { if (e.key === 'Enter' && (e.nativeEvent.isComposing || e.keyCode === 229)) e.preventDefault(); }}
      onChange={e => edit({ ...editing!, title: e.target.value })} />
    <button className="primary" disabled={!editing?.title.trim()}>{t('Save')}</button>
    <button type="button" onClick={() => edit(undefined)}>{t('Cancel')}</button>
  </form>;

  return <section className="goal-map" ref={panel} tabIndex={-1} aria-label={t('Long-term goals')} onKeyDown={e => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === 'Escape') { e.preventDefault(); cancel(); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !(e.target instanceof HTMLInputElement)) {
      e.preventDefault();
      const next = (e.shiftKey ? future : past).at(-1);
      if (next) change(next, e.shiftKey ? 'redo' : 'undo');
    }
  }}>
    <div className="goal-head">
      <h2>{t('Long-term goals')}</h2>
      <button className="icon-button" aria-label={t('Undo')} disabled={!past.length} onClick={() => change(past.at(-1)!, 'undo')}><EditorIcon name="undo" /></button>
      <button className="icon-button" aria-label={t('Redo')} disabled={!future.length} onClick={() => change(future.at(-1)!, 'redo')}><EditorIcon name="redo" /></button>
      {current && !editing && <>
        <button aria-pressed={!!linking} onClick={() => { link(linking ? undefined : current.id); setMessage(''); }}>{t('Connect')}</button>
        <button onClick={() => edit(current)}>{t('Rename')}</button>
        <button className="danger" onClick={() => { change(removeGoal(goals, current)); select(undefined); }}>{t('Delete goal')}</button>
      </>}
      {!!goals.length && <button className="add-level" onClick={() => edit({ level: depth + 1, title: '' })}>{t('+ Level')}</button>}
    </div>
    <p role="status">{message ? t(message) : linking ? t('Choose a neighboring goal or a project. Repeat to disconnect. Esc cancels.')
      : t('Drag a goal to a neighboring level or a project to toggle a link. Select a goal for more options.')}</p>
    {!!unavailable.length && <p role="alert">{t('Could not read {names}', { names: unavailable.join(', ') })}</p>}
    <svg className="goal-guide" aria-hidden="true"><line ref={guide} /></svg>
    <div className="goal-scroll">
      <div className="goal-canvas" style={{ paddingBottom: 28 + edges.filter(e => e.skip).length * 5 }}>
        <Connections edges={edges} selected={selectedKey} />
        {Array.from({ length: Math.max(depth, editing?.level ?? 1) }, (_, i) => i + 1).map(level =>
          <div key={level} className="goal-column">
            <h3>{t('Level {n}', { n: level })}</h3>
            {goals.filter(g => g.level === level).map(g => {
              const missing = g.projects.some(key => !roots.has(key));
              const hint = g.level > 1 && !g.parents.length ? 'Needs a parent' :
                !branches.has(g.id) && !g.projects.length ? 'Needs a project' : '';
              return <div className="goal-row" key={g.id}>
                <button data-vertex={'g'+g.id} className={related.has('g'+g.id) ? 'related' : ''} aria-pressed={g === current}
                  onPointerDown={e => {
                    if (e.button !== 0 || !e.isPrimary) return;
                    drag.current = { x: e.clientX, y: e.clientY, active: false };
                    e.currentTarget.setPointerCapture?.(e.pointerId);
                  }}
                  onPointerMove={e => pointerMove(e, g)} onPointerUp={e => pointerUp(e, g)}
                  onPointerCancel={() => { drag.current = null; link(undefined); guide.current!.style.visibility = 'hidden'; }}
                  onClick={() => {
                    if (drag.current?.active) return;
                    if (linking && current) target(current, 'g'+g.id);
                    else { select(current === g ? undefined : g.id); setMessage(''); }
                  }}>
                  {g.title}{hint && <small>{t(hint)}</small>}
                </button>
                {missing && <button className="missing-project" disabled={!!unavailable.length}
                  onClick={() => change(goals.map(goal => goal === g ? { ...goal, projects: goal.projects.filter(k => roots.has(k)) } : goal))}>
                  {t('Clear missing project links')}</button>}
                {editing?.id === g.id && form}
              </div>;
            })}
            {editing?.level === level && !editing.id ? form :
              <button className="new-goal" onClick={() => edit({ level, title: '' })}>{t('+ Goal')}</button>}
          </div>)}
        <div className="goal-column project-column">
          <h3>{t('Deliverable projects')}</h3>
          {projects.map(p => {
            const title = p.title || t('Untitled task');
            const open = () => onReveal(p.id, p.workspace);
            return <div className="goal-project" data-vertex={'p'+p.key} key={p.key}>
              <button className={related.has('p'+p.key) ? 'related' : ''} aria-pressed={current ? related.has('p'+p.key) : undefined}
                onClick={() => current ? target(current, 'p'+p.key) : open()}>
                {p.name && <small>{p.name}</small>}
                {p.done && <span aria-label={t('Completed')}>✓ </span>}{title}
              </button>
              <button aria-label={t('Show {title} in task tree', { title })} onClick={open}>↗</button>
            </div>;
          })}
          <p>{t('Each root task is a project with a finish you control. Open it to work in the tree.')}</p>
        </div>
      </div>
    </div>
  </section>;
}
