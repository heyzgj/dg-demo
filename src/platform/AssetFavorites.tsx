import { createContext, useContext, useEffect, useMemo, useReducer } from 'react'
import { Star } from 'lucide-react'
import './assetFavorites.css'

// Directory keys include both the current identity and the type of asset.
const memory = new Map<string, Set<string>>()
function load(key: string) {
  const unsaved = memory.get(key)
  if (unsaved) return unsaved
  try {
    const items = JSON.parse(localStorage.getItem(key) ?? '[]')
    if (Array.isArray(items)) return new Set<string>(items.filter(id => typeof id === 'string'))
  } catch { /* Storage is optional in the standalone demo. */ }
  return new Set<string>()
}

export function useFavorites(directoryKey: string) {
  const key = 'sandbox.bits.v2.review.stars.' + directoryKey
  const [version, refresh] = useReducer(n => n + 1, 0)
  const ids = useMemo(() => load(key), [key, version])
  useEffect(() => {
    function sync(event: StorageEvent) {
      if (event.key === key || event.key === null) refresh()
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [key])

  function update(items: string[], active: boolean) {
    const next = new Set(load(key))
    for (const id of items) active ? next.add(id) : next.delete(id)
    try {
      localStorage.setItem(key, JSON.stringify([...next]))
      memory.delete(key)
    } catch { memory.set(key, next) }
    refresh()
  }
  return { ids, update }
}

export const Favorites = createContext<ReturnType<typeof useFavorites> | null>(null)

export function FavoriteButton({ id, name = id, detail = false }: {
  id: string; name?: string; detail?: boolean
}) {
  const favorites = useContext(Favorites)
  if (!favorites) return null
  const active = favorites.ids.has(id)
  const label = active ? '取消收藏' : '收藏'
  return (
    <button type="button" className="pf-icon pf-star" title={label}
      aria-label={label + ' ' + name} aria-pressed={active}
      onClick={() => favorites.update([id], !active)}>
      <Star size={detail ? 18 : 15} fill={active ? 'currentColor' : 'none'} strokeWidth={1.8} aria-hidden />
    </button>
  )
}
