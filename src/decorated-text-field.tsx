import { useRef, useState } from 'react'
import { artLetters, insertDecoration, letterStyles, symbolGroups, type LetterStyle } from './text-decorations'

export function DecoratedTextField({ label, ariaLabel, field, value, style, disabled, change, changeStyle }: {
  label: string; ariaLabel: string; field: string; value: string; style: LetterStyle; disabled: boolean;
  change: (value: string) => void; changeStyle: (value: LetterStyle) => void;
}) {
  const [open, setOpen] = useState(false), [tab, setTab] = useState<'styles' | 'symbols'>('styles')
  const [group, setGroup] = useState('全部'), [notice, setNotice] = useState('')
  const input = useRef<HTMLInputElement>(null), selection = useRef<{ start: number; end: number } | undefined>(undefined)
  const sample = /[A-Za-z0-9]/.test(value) ? value : value ? `${value} · Music` : 'Music'
  const panelId = `music-${field}-decoration`
  function remember() {
    if (input.current) selection.current = { start: input.current.selectionStart ?? value.length, end: input.current.selectionEnd ?? value.length }
  }
  function insert(symbol: string) {
    const range = input.current ? { start: input.current.selectionStart ?? value.length, end: input.current.selectionEnd ?? value.length }
      : selection.current ?? { start: value.length, end: value.length }
    const next = insertDecoration(value, range.start, range.end, symbol)
    if (!next) { setNotice('已达到输入长度上限，请先删减文字。'); return }
    change(next.value); selection.current = { start: next.cursor, end: next.cursor }; setNotice('')
    requestAnimationFrame(() => { input.current?.focus(); input.current?.setSelectionRange(next.cursor, next.cursor) })
  }
  return <div className="decorated-field" data-decoration-field={field}>
    <label htmlFor={`music-${field}-input`}>{label}</label>
    <div className="decoration-input-row"><input id={`music-${field}-input`} ref={input} aria-label={ariaLabel} maxLength={100} disabled={disabled}
      value={value} onChange={event => { change(event.target.value); remember(); setNotice('') }} onSelect={remember} />
      <button type="button" className="secondary decoration-toggle" disabled={disabled} aria-label={`${label}艺术字与符号`} aria-expanded={open} aria-controls={panelId}
        title="艺术字与符号" onClick={() => setOpen(previous => !previous)}>{open ? '▴' : '▾'}</button></div>
    {open && <div className="decoration-panel" id={panelId}>
      <div className="decoration-tabs" role="group" aria-label={`${label}文字装饰`}>
        <button type="button" className={tab === 'styles' ? 'primary' : 'secondary'} aria-pressed={tab === 'styles'} onClick={() => setTab('styles')}>艺术字 · 30</button>
        <button type="button" className={tab === 'symbols' ? 'primary' : 'secondary'} aria-pressed={tab === 'symbols'} onClick={() => setTab('symbols')}>符号 · 50</button>
      </div>
      <div className="decoration-live" aria-live="polite">{artLetters(value, style) || '输入文字即可预览'}</div>
      {tab === 'styles' ? <div className="decoration-style-grid">{letterStyles.map(([id, name]) => <button type="button" key={id} data-letter-style={id}
        className={style === id ? 'primary' : 'secondary'} aria-pressed={style === id} disabled={disabled} title={`${name}：${artLetters(sample, id)}`}
        onClick={() => changeStyle(id)}><span>{name}</span><b>{artLetters(sample, id)}</b></button>)}</div>
        : <><div className="decoration-categories" role="group" aria-label="符号分类">{['全部', ...symbolGroups.map(item => item.name)].map(name => <button type="button" key={name}
          className={name === group ? 'primary' : 'secondary'} aria-pressed={name === group} onClick={() => setGroup(name)}>{name}</button>)}</div>
          <div className="decoration-symbol-grid">{symbolGroups.filter(item => group === '全部' || item.name === group).flatMap(item => item.symbols.map(symbol => <button
            type="button" className="secondary" key={symbol} data-symbol={symbol} disabled={disabled} aria-label={`插入 ${symbol}`} title={`插入 ${symbol}`}
            onMouseDown={event => event.preventDefault()} onClick={() => insert(symbol)}>{symbol}</button>))}</div></>}
      <small>英文可转换字形，中文保留原字；符号插入光标处，显示效果取决于系统字体。</small>
      {notice && <small role="status" className="warning">{notice}</small>}
    </div>}
  </div>
}
