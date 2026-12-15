import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { normalizeQueueTag } from './queue';
import { useUI } from './preferences';

type PopoverProps = {
  anchor: HTMLElement;
  label: string;
  onClose: (restoreFocus?: boolean) => void;
  onSubmit: () => void;
  children: ReactNode;
};

export default function AnnotationPopover({ anchor, label, onClose, onSubmit, children }: PopoverProps) {
  const panel = useRef<HTMLFormElement>(null);
  const [position, setPosition] = useState({ left: 0, top: 0, origin: 0 });
  const close = useRef(onClose); close.current = onClose;
  useLayoutEffect(() => {
    const place = () => {
      if (!panel.current) return;
      const button = anchor.getBoundingClientRect();
      const box = panel.current.getBoundingClientRect();
      const center = button.top + button.height / 2;
      const top = Math.max(8, Math.min(center - panel.current.offsetHeight / 2, innerHeight - panel.current.offsetHeight - 8));
      setPosition({ left: Math.max(8, Math.min(button.right + 6, innerWidth - box.width - 8)), top, origin: center - top });
    };
    place();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(place) : null;
    if (panel.current) observer?.observe(panel.current);
    const outside = (event: PointerEvent) => {
      if (!panel.current?.contains(event.target as Node)) close.current(false);
    };
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    document.addEventListener('pointerdown', outside);
    return () => { observer?.disconnect(); window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true); document.removeEventListener('pointerdown', outside); };
  }, [anchor]);
  return <form ref={panel} className="tool-editor tool-popover" role="dialog" aria-label={label}
    style={{ left: position.left, top: position.top, '--tool-origin': `${position.origin}px` } as CSSProperties}
    onSubmit={event => { event.preventDefault(); onSubmit(); }}
    onKeyDown={event => {
      event.stopPropagation();
      if (event.nativeEvent.isComposing || event.keyCode === 229) { if (event.key === 'Enter') event.preventDefault(); return; }
      if (event.key === 'Escape') { event.preventDefault(); onClose(); }
    }}>
    {children}
  </form>;
}

export function QueueTagEditor({ anchor, initial, onClose, onSave }: Pick<PopoverProps, 'anchor' | 'onClose'> & {
  initial: string; onSave: (tag: string) => void;
}) {
  const { t } = useUI();
  const [value, setValue] = useState(initial);
  const tag = normalizeQueueTag(value);
  return <AnnotationPopover anchor={anchor} label={t('Queue tag for this branch')} onClose={onClose}
    onSubmit={() => { if (tag) onSave(tag); }}>
    <label>{t('Queue tag')}
      <span className="tool-create-input">
        <input autoFocus value={value} onChange={event => setValue(event.target.value)}
          onFocus={event => event.target.select()} />
      </span>
    </label>
    <p className="tag-help">{t('Shown on this task and its descendants in the queue.')}</p>
    <div className="tool-editor-actions">
      {initial && <button type="button" className="remove-tag" onClick={() => onSave('')}>{t('Remove tag')}</button>}
      <button type="button" onClick={() => onClose()}>{t('Cancel')}</button>
      <button type="submit" disabled={!tag}>{t('Apply')}</button>
    </div>
  </AnnotationPopover>;
}
