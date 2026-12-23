import { useSyncExternalStore, type AnchorHTMLAttributes } from 'react'

// A tiny router: the URL is the state. navigate() changes it, useUrl() re-renders on change.
export function navigate(to: string, replace = false) {
  history[replace ? 'replaceState' : 'pushState'](null, '', to)
  dispatchEvent(new PopStateEvent('popstate'))
}
const subscribe = (cb: () => void) => {
  addEventListener('popstate', cb)
  return () => removeEventListener('popstate', cb)
}
export const useUrl = () => new URL(useSyncExternalStore(subscribe, () => location.href, () => location.href))

// An <a> that navigates without a page reload, but still opens in a new tab on ctrl/cmd-click.
export function Link(props: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; replace?: boolean }) {
  const { replace, ...rest } = props
  return (
    <a
      {...rest}
      onClick={(e) => {
        props.onClick?.(e)
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || props.target) return
        e.preventDefault()
        navigate(props.href, replace)
      }}
    />
  )
}
