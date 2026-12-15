import { useState } from 'react';
import AnnotationPopover from './AnnotationPopover';
import { useUI } from './preferences';
import { validToolName, uniqueTools, toolKey, toolColor } from './toolAnnotation';

export default function ToolEditor({ createOnly = false, anchor, initial, options, onCreate, onSave, onClose }: { createOnly?: boolean; anchor: HTMLElement; initial: string[]; options: string[]; onCreate: (tool: string) => void; onSave: (tools: string[]) => void; onClose: (restoreFocus?: boolean) => void }) {
  const { t } = useUI();
  const [value, setValue] = useState('');
  const [creating, setCreating] = useState(createOnly);
  const [selected, setSelected] = useState(initial);
  const choices = uniqueTools([...options, ...selected]);
  const [error, setError] = useState(false);
  const create = () => {
    const name = value.trim();
    if (!validToolName(name)) { setError(true); return; }
    onCreate(name);
    const next = uniqueTools([...selected, name]);
    if (createOnly) { onSave(next); return; }
    setSelected(next); setValue(''); setCreating(false);
  };
  return <AnnotationPopover anchor={anchor} label={t('Assign tools')} onClose={onClose}
    onSubmit={() => { if (creating) create(); else onSave(selected); }}>
    {!createOnly && <div className="tool-choices">{choices.map((name, index) => <button type="button" role="checkbox" key={toolKey(name)} autoFocus={index === 0}
      className={`tool-badge tool-choice tool-color-${toolColor(name)}`} aria-checked={selected.some(s => toolKey(s) === toolKey(name))}
      onClick={() => setSelected(selected.some(s => toolKey(s) === toolKey(name)) ? selected.filter(s => toolKey(s) !== toolKey(name)) : uniqueTools([...selected, name]))}>
      <span className="tool-choice-check" aria-hidden="true">{selected.some(s => toolKey(s) === toolKey(name)) ? '✓' : '+'}</span>{name}</button>)}
      <button type="button" className="tool-badge tool-choice tool-create" autoFocus={!choices.length} aria-expanded={creating} onClick={() => { setCreating(true); setError(false); }}>{t('Create')}</button>
    </div>}
    {creating && <div className="tool-create-input"><input autoFocus aria-label={t('New tool')} placeholder={t('New tool')} value={value} onChange={event => { setValue(event.target.value); setError(false); }} />{!createOnly && <button type="button" onClick={create}>{t('Add')}</button>}</div>}
    {error && <p role="alert">{t('Use a tool name without comment delimiters or control characters.')}</p>}
    {!createOnly && <div className="tool-editor-actions"><button type="button" onClick={() => onClose()}>{t('Cancel')}</button><button type="button" onClick={() => onSave(selected)}>{t('Apply')}</button></div>}
  </AnnotationPopover>;
}
