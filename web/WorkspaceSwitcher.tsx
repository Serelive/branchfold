import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import EditorIcon from './EditorIcon';
import { useUI } from './preferences';
import { nameKey, type Workspaces } from './storage';

type Props = {
  index: Workspaces;
  tabScroll: RefObject<number>;
  onUpdate: (next: Workspaces) => boolean;
  canDelete: boolean;
};

export default function WorkspaceSwitcher({ index, tabScroll, onUpdate, canDelete }: Props) {
  const { t } = useUI();
  const { active, spaces } = index;
  const current = spaces.find(space => space.id === active)!;
  const [mode, setMode] = useState<'list' | 'create' | 'rename' | 'delete' | null>(null);
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const open = mode !== null;

  useLayoutEffect(() => {
    // Switching workspaces remounts the editor, including the scrolling strip.
    const button = trigger.current;
    const tabs = button?.closest('.space-tabs');
    if (!button || !tabs) return;
    tabs.scrollLeft = tabScroll.current;
    button.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    return () => { tabScroll.current = tabs.scrollLeft; };
  }, [current.name, tabScroll]);

  useLayoutEffect(() => {
    const button = trigger.current;
    const tabs = button?.closest('.space-tabs');
    if (!open || !button || !tabs) return;
    // The sticky strip positions the menu outside the scrolling tab list.
    const align = () => button.parentElement?.style.setProperty('--tab-left', `${button.offsetLeft - tabs.scrollLeft}px`);
    align();
    tabs.addEventListener('scroll', align);
    window.addEventListener('resize', align);
    return () => { tabs.removeEventListener('scroll', align); window.removeEventListener('resize', align); };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setMode(null);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  function close() {
    setMode(null);
    trigger.current?.focus();
  }
  function update(next: Workspaces) {
    if (onUpdate(next)) close();
    else setError('Workspace changes could not be saved. Export your tasks before reloading.');
  }
  function submit() {
    const name = value.trim();
    if (!name) return;
    if (spaces.some(space => (mode === 'create' || space.id !== active) && nameKey(space.name) === nameKey(name))) {
      setError('A workspace with this name already exists.');
      return;
    }
    if (mode === 'create') {
      const id = crypto.randomUUID();
      update({ active: id, spaces: [...spaces, { id, name }] });
    } else {
      update({ active, spaces: spaces.map(space => space.id === active ? { ...space, name } : space) });
    }
  }

  return <div className="space-switcher" ref={root}
    onBlur={event => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setMode(null); }}
    onKeyDown={event => {
      event.stopPropagation();
      if (event.nativeEvent.isComposing || event.keyCode === 229) {
        if (event.key === 'Enter') event.preventDefault();
      } else if (open && event.key === 'Escape') { event.preventDefault(); close(); }
    }}>
    <button ref={trigger} className="space-tab space-trigger" data-name={current.name} aria-current="true"
      aria-label={`${t('Workspace')} ${current.name}`} aria-expanded={open} title={t('Workspaces')}
      onClick={() => { setError(''); setMode(open ? null : 'list'); }}>
      <strong>{current.name}</strong><EditorIcon name="down" />
    </button>
    {open && <section className="space-panel" aria-label={t('Workspaces')}>
      {mode === 'list' ? <>
        <div className="space-list">{spaces.map(space =>
          <button key={space.id} aria-current={active === space.id ? 'true' : undefined}
            onClick={() => active === space.id ? close() : update({ active: space.id, spaces })}>
            {space.name}{active === space.id && <span aria-hidden="true">✓</span>}
          </button>)}</div>
        <button className="space-add" onClick={() => { setValue(''); setError(''); setMode('create'); }}>{t('+ New workspace')}</button>
        <div className="space-actions">
          <button onClick={() => { setValue(current.name); setError(''); setMode('rename'); }}>{t('Rename workspace')}</button>
          {canDelete && spaces.length > 1 && <button className="danger" onClick={() => { setError(''); setMode('delete'); }}>{t('Delete workspace')}</button>}
        </div>
      </> : mode === 'delete' ? <>
        <p>{t('Permanently delete “{name}” and all its tasks? Export a backup first if needed.', { name: current.name })}</p>
        <div className="space-actions">
          <button autoFocus onClick={close}>{t('Cancel')}</button>
          <button className="danger" onClick={() => {
            const remaining = spaces.filter(space => space.id !== active);
            update({ active: remaining[0].id, spaces: remaining });
          }}>{t('Delete permanently')}</button>
        </div>
      </> : <form onSubmit={event => { event.preventDefault(); submit(); }}>
        <label>{t(mode === 'create' ? 'New workspace' : 'Rename workspace')}
          <input autoFocus aria-label={t('Workspace name')} value={value} onFocus={event => event.target.select()}
            onChange={event => { setValue(event.target.value); setError(''); }} />
        </label>
        <div className="space-actions"><button type="button" onClick={close}>{t('Cancel')}</button>
          <button disabled={!value.trim()}>{t(mode === 'create' ? 'Create workspace' : 'Rename')}</button>
        </div>
      </form>}
      {error && <p role="alert">{t(error)}</p>}
    </section>}
  </div>;
}
