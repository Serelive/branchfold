import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { arrange, canConnect, columnsFor, GOALS_KEY, loadGraph, placeCard, projectRoots, toggleLink, type Card, type Graph, type Project } from './goals';
import { useGoalDrag, type Drop } from './goalDrag';
import { useUI } from './preferences';
import EditorIcon from './EditorIcon';
import './goals.css';

type Props = {
  sources: Parameters<typeof projectRoots>[0];
  unavailable: string[];
  initial?: Graph;
  onRenameProject: (project: Project, title: string) => boolean;
  onChange?: (graph: Graph) => void;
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
      const rects = new Map(cards.map(card => [card.dataset.vertex, {
        left: card.querySelector('.handle-left')!.getBoundingClientRect(),
        right: card.querySelector('.handle-right')?.getBoundingClientRect(),
      }]));
      const origin = canvas.getBoundingClientRect();
      let lane = 0;
      setPaths(edges.map(({ from, to, skip }) => {
        const a = rects.get(from)!.right!, b = rects.get(to)!.left;
        const x = a.left + a.width / 2 - origin.left, y = a.top + a.height / 2 - origin.top;
        const u = b.left + b.width / 2 - origin.left, v = b.top + b.height / 2 - origin.top;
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

function start(initial?: Graph) {
  try {
    const raw = initial ? null : localStorage.getItem(GOALS_KEY);
    return { raw, graph: initial ?? loadGraph(raw) };
  } catch { return null; }
}

type Edit = { title: string; key?: string; project?: Project; level: number; slot: number; parent?: string; insert?: boolean };
type Step = { graph: Graph } | { project: Project; title: string };

export default function GoalMap({ sources, unavailable, initial, onChange, onRenameProject, onReveal, onClose }: Props) {
  const { t } = useUI();
  const [map, setMap] = useState(() => start(initial));
  const [past, setPast] = useState<Step[]>([]);
  const [future, setFuture] = useState<Step[]>([]);
  const [selected, select] = useState<string>();
  const [editing, edit] = useState<Edit>();
  const [message, setMessage] = useState('');
  const [linking, link] = useState<string>();
  const panel = useRef<HTMLElement>(null);
  const graph = map?.graph ?? { goals: [] };
  const { goals } = graph;
  const { columns, home } = useMemo(() => columnsFor(graph, projectRoots(sources)), [graph, sources]);
  const cards = useMemo(() => new Map(columns.flat().map(c => [c.key, c])), [columns]);
  const current = selected ? cards.get(selected) : undefined;
  const branches = new Set(goals.flatMap(g => g.parents));
  const edges = useMemo(() => goals.flatMap(g => [
    ...g.parents.map(id => ({ from: 'g'+id, to: 'g'+g.id, skip: false })),
    ...g.projects.flatMap(key => {
      const p = cards.get('p'+key);
      return p ? [{ from: 'g'+g.id, to: p.key, skip: p.level > g.level + 1 }] : [];
    }),
  ]), [goals, cards, editing?.level, editing?.slot]);
  const related = new Set(edges.flatMap(e => e.from === selected ? [e.to] : e.to === selected ? [e.from] : []));
  const { drag, guide, handlers, cancel } = useGoalDrag(drop);
  const source = cards.get(drag?.key ?? linking ?? '');
  const preview = drag?.drop;
  const focusKey = useRef<string | undefined>(undefined);

  useLayoutEffect(() => { panel.current?.focus(); }, []);
  useLayoutEffect(() => {
    if (editing || !focusKey.current) return;
    const rows = Array.from(panel.current?.querySelectorAll<HTMLElement>('[data-vertex]') ?? []);
    const row = rows.find(el => el.dataset.vertex === focusKey.current);
    (row?.querySelector<HTMLElement>('.goal-box') ?? panel.current)?.focus({ preventScroll: true });
    row?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    focusKey.current = undefined;
  });

  function focus(key?: string) {
    focusKey.current = key ?? 'panel';
    select(key);
  }
  function change(step: Step, direction?: 'undo' | 'redo') {
    if (!map) return;
    let inverse: Step;
    if ('project' in step) {
      if (!onRenameProject(step.project, step.title)) {
        setMessage('Project changed. Reopen Goals before editing it.'); return;
      }
      inverse = { project: { ...step.project, title: step.title }, title: step.project.title };
    } else {
      const next = step.graph;
      if (next === graph) return;
      let raw = map.raw;
      if (onChange) onChange(next);
      else if (!initial) try {
        if (localStorage.getItem(GOALS_KEY) !== raw) throw new Error();
        raw = JSON.stringify(next.layout ? next : next.goals);
        localStorage.setItem(GOALS_KEY, raw);
      } catch {
        setMessage('Could not save the map. Check browser storage and reopen Goals.'); return;
      }
      inverse = { graph };
      setMap({ graph: next, raw });
    }
    if (direction) focusKey.current = selected ?? 'panel';
    setPast(direction === 'undo' ? past.slice(0, -1) : [...past, inverse].slice(-100));
    setFuture(direction === 'undo' ? [...future, inverse] : direction === 'redo' ? future.slice(0, -1) : []);
    edit(undefined); link(undefined); setMessage('');
    return true;
  }
  function move(card: Card, level: number, slot: number) {
    const next = placeCard(graph, columns, home, card, level, slot);
    if (change({ graph: next })) {
      const removed = edges.length - next.goals.reduce((n,g) => n + g.parents.length + g.projects.filter(k => cards.has('p'+k)).length, 0);
      if (removed) setMessage('Invalid links removed. Undo restores the move and links.');
      focus(card.key);
    }
  }
  function drop(key: string, dest: Drop) {
    const card = cards.get(key);
    if (!card) return;
    link(undefined);
    if ('slot' in dest) { move(card, dest.level, dest.slot); return; }
    const other = cards.get(dest.target);
    if (!other || !canConnect(goals, card, other)) {
      setMessage('Link adjacent goals, or a terminal goal to a project farther right.'); return;
    }
    change({ graph: toggleLink(graph, card, other) });
    focus(card.key);
  }
  function activate(card: Card, handle = false) {
    if (editing) return;
    if (linking && linking !== card.key) { drop(linking, { target: card.key }); return; }
    setMessage(''); select(card.key);
    link(handle && !linking ? card.key : undefined);
  }
  function rename(card: Card) {
    if (editing) return;
    setMessage(''); link(undefined); select(card.key);
    edit({ key: card.key, project: card.project, level: card.level, slot: columns[card.level - 1].indexOf(card), title: card.title });
  }
  function create(level: number, slot: number, parent?: Card, insert = false) {
    setMessage(''); link(undefined);
    edit({ level, slot, title: '', insert, parent: parent?.goal && !parent.goal.projects.length ? parent.goal.id : undefined });
  }
  function child(card: Card, last: boolean) {
    if (!card.goal || card.goal.projects.length) {
      setMessage('Disconnect projects before creating a lower goal.'); return;
    }
    const insert = card.level === columns.length || (card.level + 1 === home && home === columns.length && columns[home-1].every(c => c.project));
    create(card.level + 1, last && !insert ? columns[card.level].length : 0, card, insert);
  }
  function submit() {
    if (!editing) return;
    const { key, level, slot, parent, insert } = editing;
    const title = editing.title.trim();
    if (!title) return;
    const card = key ? cards.get(key) : undefined;
    if (key && (!card || editing.project?.title !== card.project?.title)) {
      setMessage('Project changed. Reopen Goals before editing it.'); return;
    }
    if (card) {
      if (card.title === title) edit(undefined);
      else if (card.project) {
        if (!change({ project: card.project, title })) return;
      } else if (!change({ graph: { ...graph, goals: goals.map(g => g === card.goal ? { ...g, title } : g) } })) return;
      focus(card.key);
      return true;
    }
    const goal = { id: crypto.randomUUID(), title, level, parents: parent ? [parent] : [], projects: [] };
    const next = columns.map(col => col.slice());
    if (insert) next.splice(level - 1, 0, []);
    next[level - 1].splice(slot, 0, { goal, key: 'g'+goal.id, title, level });
    const newHome = insert && level <= home ? home + 1 : home;
    const updated = arrange(graph, next, newHome);
    if (change({ graph: updated })) focus('g'+goal.id);
  }
  function remove(card: Card) {
    if (!card.goal) return;
    const rows = columns[card.level - 1];
    const index = rows.indexOf(card);
    const next = columns.map(col => col.filter(c => c !== card));
    if (change({ graph: arrange(graph, next, home) })) focus((rows[index+1] ?? rows[index-1])?.key);
  }
  function keyboard(e: KeyboardEvent) {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    const target = e.target as HTMLElement;
    if (e.key === 'Escape') {
      e.preventDefault();
      if (drag) cancel();
      else if (editing) { edit(undefined); focus(selected); }
      else if (linking) link(undefined);
      else if (current) focus();
      else onClose();
      setMessage(''); return;
    }
    if (drag) return;
    if (target instanceof HTMLInputElement) {
      if (editing?.key && e.key === 'Backspace' && !editing.title && !e.repeat) {
        const card = cards.get(editing.key);
        if (card?.goal) { e.preventDefault(); remove(card); }
      } else if (editing?.key && (e.key === 'Tab' || (e.ctrlKey && e.key.startsWith('Arrow')))) {
        e.preventDefault();
        const card = cards.get(editing.key);
        if (!card) return;
        const vertical = e.key === 'ArrowUp' || e.key === 'ArrowDown';
        const delta = e.shiftKey || e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 1;
        const level = vertical ? card.level : card.level + delta;
        const index = columns[card.level - 1].indexOf(card);
        if (columns[level - 1]) {
          const slot = vertical ? index + (delta < 0 ? -1 : 2) : Math.min(index, columns[level - 1].length);
          const next = placeCard(graph, columns, home, card, level, slot);
          if (change({ graph: next })) edit({ ...editing, level });
        }
      } else if (editing?.key && e.ctrlKey && e.key === 'Enter') {
        e.preventDefault();
        const card = cards.get(editing.key);
        if (card?.goal && editing.title.trim() && !card.goal.projects.length && submit()) child(card, e.altKey);
      }
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      const next = (e.shiftKey ? future : past).at(-1);
      if (next) change(next, e.shiftKey ? 'redo' : 'undo');
      return;
    }
    const card = cards.get(target.closest<HTMLElement>('[data-vertex]')?.dataset.vertex ?? '');
    if (!card || !target.matches('.goal-box') || editing) return;
    const rows = columns[card.level - 1], i = rows.indexOf(card);
    const delta = e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 1;
    if (e.key.startsWith('Arrow')) {
      e.preventDefault();
      const vertical = e.key === 'ArrowUp' || e.key === 'ArrowDown';
      const level = vertical ? card.level : card.level + delta;
      const col = columns[level - 1];
      if (!col) return;
      if (e.ctrlKey || e.metaKey) {
        move(card, level, vertical ? i + (delta < 0 ? -1 : 2) : Math.min(i, col.length));
      } else {
        const next = col[vertical ? i + delta : Math.min(i, col.length - 1)];
        if (next) focus(next.key);
      }
      return;
    }
    if (e.ctrlKey || e.metaKey) return;
    switch (e.key.toLowerCase()) {
      case 'enter': case 'f2':
        if (linking) activate(card); else rename(card);
        break;
      case 'b': create(card.level, i + 1); break;
      case 'c': if (card.goal) child(card, e.altKey); break;
      case 'delete': case 'backspace': remove(card); break;
      case ' ': activate(card, true); break;
      default: return;
    }
    e.preventDefault();
  }

  if (!map) return <p role="alert" className="warning">{t('Could not read the goal map. Stored data is unchanged.')}</p>;
  const form = <form className="goal-form" onSubmit={e => { e.preventDefault(); submit(); }}>
    <input autoFocus aria-label={t(current?.project && editing?.key ? 'Project title' : 'Goal title')}
      placeholder={t('Goal title')} value={editing?.title ?? ''}
      onFocus={e => e.target.select()}
      onKeyDown={e => { if (e.key === 'Enter' && (e.nativeEvent.isComposing || e.keyCode === 229)) e.preventDefault(); }}
      onChange={e => edit({ ...editing!, title: e.target.value })} />
    <button className="primary" disabled={!editing?.title.trim()}>{t('Save')}</button>
    <button type="button" onClick={() => { edit(undefined); focus(selected); }}>{t('Cancel')}</button>
  </form>;

  function handle(card: Card, side: 'left' | 'right') {
    const label = t(side === 'left' ? 'Move or connect {title}' : 'Connect {title}', { title: card.title || t('Untitled task') });
    return <button className={'drag-handle handle-'+side} disabled={!!editing} aria-label={label} title={label}
      {...handlers(card.key, side, () => activate(card, true))}>
      <span className={'task-anchor parent' + (card.project?.done ? ' checked' : '')} aria-hidden="true">
        {card.project?.done && <span className="anchor-check">✓</span>}
      </span>
    </button>;
  }
  function renderCard(card: Card, index: number) {
    const { goal, project, key } = card;
    const title = card.title || t('Untitled task');
    const valid = source && canConnect(goals, source, card);
    const hint = goal && (goal.level > 1 && !goal.parents.length ? 'Needs a parent' :
      !branches.has(goal.id) && !goal.projects.length ? 'Needs a project' : '');
    const target = preview && 'target' in preview && preview.target === key;
    const state = [goal ? 'goal-row' : 'goal-project', current === card && 'selected', related.has(key) && 'related',
      source && source !== card && (valid ? 'available' : 'unavailable'), target && valid && 'drop-inside',
      source === card && 'origin'].filter(Boolean).join(' ');
    return <div key={key} className="goal-item">
      {!editing?.key && !editing?.insert && editing?.level === card.level && editing.slot === index && form}
      <div data-vertex={key} className={state}>
        {handle(card, 'left')}
        {editing?.key === key ? form :
          <button className="goal-box" aria-pressed={current === card}
            onClick={() => activate(card)} onDoubleClick={() => rename(card)}>
            {project?.name && <small>{project.name}</small>}
            {title}{hint && <small>{t(hint)}</small>}
          </button>}
        {goal ? handle(card, 'right') :
          <button className="open-project" aria-label={t('Show {title} in task tree', { title })}
            onClick={() => onReveal(project.id, project.workspace)}>↗</button>}
      </div>
      {goal?.projects.some(k => !cards.has('p'+k)) && <button className="missing-project" disabled={!!unavailable.length}
        onClick={() => change({ graph: { ...graph, goals: goals.map(g => g === goal ? { ...g, projects: g.projects.filter(k => cards.has('p'+k)) } : g) } })}>
        {t('Clear missing project links')}</button>}
    </div>;
  }
  function renderLayer(rows: Card[], i: number) {
    const level = i + 1;
    const slot = preview && 'slot' in preview && preview.level === level ? preview.slot : -1;
    const adding = editing && !editing.key && !editing.insert && editing.level === level;
    return <div key={level} className={'goal-column' + (home === level ? ' project-column' : '')} data-layer={level}>
      <h3>{home === level ? t('Deliverable projects') : t('Level {n}', { n: level })}</h3>
      {rows.map((card, index) => <div key={card.key} className={slot === index ? 'insert-before' : ''}>{renderCard(card, index)}</div>)}
      <div className={slot === rows.length ? 'insert-before' : ''}>
        {adding ? editing.slot === rows.length && form :
          <button className="new-goal" disabled={!!editing}
            onClick={() => create(level, rows.length, current?.level === level - 1 ? current : undefined)}>{t('+ Goal')}</button>}
      </div>
    </div>;
  }
  const layers = columns.map(renderLayer);
  const newLevel = columns[home-1].every(c => c.project) && home === columns.length ? home : columns.length + 1;
  if (editing?.insert) layers.splice(editing.level - 1, 0, <div key="new" className="goal-column">
    <h3>{t('Level {n}', { n: editing.level })}</h3>{form}</div>);
  const mode = editing ? 'Editing' : 'Navigation';
  return <section className="goal-map" ref={panel} tabIndex={-1} aria-label={t('Long-term goals')} onKeyDown={keyboard}>
    <div className="goal-head">
      <h2>{t('Long-term goals')}</h2>
      <button className="icon-button" aria-label={t('Undo')} disabled={!past.length} onClick={() => change(past.at(-1)!, 'undo')}><EditorIcon name="undo" /></button>
      <button className="icon-button" aria-label={t('Redo')} disabled={!future.length} onClick={() => change(future.at(-1)!, 'redo')}><EditorIcon name="redo" /></button>
      {current && !editing && <>
        <button aria-pressed={!!linking} onClick={() => linking ? link(undefined) : activate(current, true)}>{t('Connect')}</button>
        {current.goal && <button className="danger" onClick={() => remove(current)}>{t('Delete goal')}</button>}
      </>}
      <button className="add-level" disabled={!!editing || columns.length >= 1000}
        onClick={() => create(newLevel, 0, current?.level === newLevel - 1 ? current : undefined, true)}>{t('+ Level')}</button>
    </div>
    <p role="status"><span className="mode">{t(mode)}</span>{' '}
      {source ? t('Drop on a dark card to toggle its link. Use the left handle at an edge to move.') :
        message ? t(message) : editing ? t('Enter to save · Esc to cancel') :
        t('Drag left circles to place cards. Drop on a card to link. Double-click a title to edit.')}</p>
    {!!unavailable.length && <p role="alert">{t('Could not read {names}', { names: unavailable.join(', ') })}</p>}
    <svg className="goal-guide" aria-hidden="true"><line ref={guide} /></svg>
    <div className="goal-scroll">
      <div className="goal-canvas" style={{ paddingBottom: 28 + edges.filter(e => e.skip).length * 5 }}>
        <Connections edges={edges} selected={selected} />
        {layers}
      </div>
    </div>
  </section>;
}
