import { normalizeTags, MAX_TAG_LENGTH } from '@spendy/core'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

import { queryKeys } from '../../lib/query-keys'
import { useLedger } from '../../provider/services'
import { useSession } from '../auth/session'

const SUGGESTION_LIMIT = 8
const DEBOUNCE_MS = 250

/** `value`, updated only after it stops changing for `ms`. */
export function useDebounced<T>(value: T, ms: number = DEBOUNCE_MS) {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms)
    return () => clearTimeout(timer)
  }, [value, ms])
  return debounced
}

/** Existing tags starting with `query` (server-side search, limited). */
export function useTagSearch(query: string, limit = SUGGESTION_LIMIT) {
  const ledger = useLedger()
  const userId = useSession().session?.user.id
  const debounced = useDebounced(query.trim())

  return useQuery({
    queryKey: queryKeys.tags(userId, `${debounced}:${limit}`),
    enabled: Boolean(userId),
    placeholderData: keepPreviousData,
    queryFn: () => ledger.searchTags(debounced, limit),
  })
}

/**
 * Type-to-create-or-pick tag entry (F8) bound to a list of tag names. Suggestions are existing
 * tags matching the typed text that aren't already added.
 */
export function useTagInput(tags: string[], onChange: (tags: string[]) => void) {
  const [query, setQuery] = useState('')
  const search = useTagSearch(query)
  const added = new Set(tags.map((t) => t.toLowerCase()))
  const suggestions = (search.data ?? [])
    .map((t) => t.name)
    .filter((n) => !added.has(n.toLowerCase()))

  return {
    query,
    setQuery: (value: string) => setQuery(value.slice(0, MAX_TAG_LENGTH)),
    suggestions,
    add: (tag: string) => {
      onChange(normalizeTags([...tags, tag]))
      setQuery('')
    },
    remove: (tag: string) => onChange(tags.filter((t) => t !== tag)),
  }
}
