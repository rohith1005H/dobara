import { useState } from 'react'
import { api, useFetch, ACTIONS, LANGS, type Action, type Brand, type Lang } from './api.ts'
import { Icon } from './icons.tsx'
import { Tempo } from './art/Tempo.tsx'

export function Settings() {
  const brands = useFetch<Brand[]>('/brands')
  return (
    <div className="settings">
      <title>Brands · Dobara</title>
      <header className="settings-head">
        <h1>Brands</h1>
        <p>How the bot talks for each brand, and what it may fix without asking a person. Changes apply from the next&nbsp;message.</p>
      </header>
      {brands.error && <p className="inline-error banner" role="alert">The brands didn’t load. {brands.error.message} <button className="link" onClick={brands.reload}>Try again</button></p>}
      {brands.loading && !brands.data && (
        <div aria-busy="true" aria-label="Loading brands">
          {[0, 1, 2, 3].map((i) => <div key={i} className="brand"><span className="skeleton" style={{ height: 24, width: 130 }} /><span className="skeleton" style={{ height: 84 }} /></div>)}
        </div>
      )}
      {brands.data?.length === 0 && (
        <div className="empty">
          <Tempo mood="asleep" width={240} />
          <h2>No brands yet</h2>
          <p>A brand shows up here with its first failed delivery.</p>
        </div>
      )}
      {brands.data?.map((b) => <BrandForm key={b.brand} brand={b} />)}
    </div>
  )
}

function BrandForm({ brand }: { brand: Brand }) {
  const [saved, setSaved] = useState(brand) // what the server has
  const [form, setForm] = useState(brand) // what is on screen
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | string>('idle')
  const dirty = JSON.stringify(form) !== JSON.stringify(saved)
  // Keeps the server's order, so ticking a box off and on again counts as no change.
  const toggle = <T,>(all: T[], list: T[], v: T) => all.filter((x) => (x === v ? !list.includes(x) : list.includes(x)))
  const langs = Object.keys(LANGS) as Lang[]
  const actions = Object.keys(ACTIONS) as Action[]
  const id = 'brand-' + brand.brand.replace(/\W+/g, '-')
  const edit = (next: Brand) => {
    setForm(next)
    setState('idle')
  }

  return (
    <form
      className="brand"
      aria-labelledby={id}
      onSubmit={async (e) => {
        e.preventDefault()
        if (form.languages.length === 0) return setState('Pick at least one language.')
        setState('saving')
        try {
          const { brand: name, ...body } = form
          await api('/brands/' + encodeURIComponent(name), { method: 'PUT', body })
          setSaved(form)
          setState('saved')
        } catch (err) {
          setState((err as Error).message)
        }
      }}
    >
      <h2 id={id}>{brand.brand}</h2>
      <div className="brand-fields">
        <fieldset>
          <legend>Tone</legend>
          <div className="segmented">
            {(['friendly', 'formal'] as const).map((t) => (
              <label key={t}>
                <input type="radio" name={id + '-tone'} checked={form.tone === t} onChange={() => edit({ ...form, tone: t })} />
                {t === 'friendly' ? 'Friendly' : 'Formal'}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend>Languages</legend>
          <div className="chips">
            {langs.map((l) => (
              <label key={l} className="chip">
                <input type="checkbox" checked={form.languages.includes(l)} onChange={() => edit({ ...form, languages: toggle(langs, form.languages, l) })} />
                <span lang={l === 'hinglish' ? 'en' : l}>{LANGS[l]}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend>The bot may</legend>
          <div className="chips">
            {actions.map((a) => (
              <label key={a} className="chip">
                <input type="checkbox" checked={form.allowedActions.includes(a)} onChange={() => edit({ ...form, allowedActions: toggle(actions, form.allowedActions, a) })} />
                <span>{ACTIONS[a]}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="brand-save" role="status">
          {(dirty || state === 'saving') && (
            <>
              <button className="btn primary" disabled={state === 'saving'}>{state === 'saving' ? 'Saving…' : 'Save changes'}</button>
              <button type="button" className="btn ghost" disabled={state === 'saving'} onClick={() => edit(saved)}>Undo</button>
            </>
          )}
          {state === 'saved' && !dirty && <span className="ok"><Icon name="check" /> Saved</span>}
          {!['idle', 'saving', 'saved'].includes(state) && <span className="inline-error">{state}</span>}
        </div>
      </div>
    </form>
  )
}
