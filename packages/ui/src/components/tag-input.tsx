import { View } from 'react-native'

import { Chip } from './chip'
import { Input } from './input'

type TagInputProps = {
  tags: string[]
  query: string
  onQueryChange: (query: string) => void
  /** Adds the typed text or a picked suggestion. */
  onAdd: (tag: string) => void
  onRemove: (tag: string) => void
  /** Existing tags matching the query that aren't added yet. */
  suggestions: string[]
  placeholder?: string
  label?: string
}

/** Type to create or pick tags (F8): added tags as removable chips, suggestions below. */
function TagInput({
  tags,
  query,
  onQueryChange,
  onAdd,
  onRemove,
  suggestions,
  placeholder = 'Add a tag',
  label = 'Tags',
}: TagInputProps) {
  return (
    <View className="gap-2.5">
      {tags.length > 0 ? (
        <View className="flex-row flex-wrap gap-2">
          {tags.map((tag) => (
            <Chip key={tag.toLowerCase()} label={tag} removable onPress={() => onRemove(tag)} />
          ))}
        </View>
      ) : null}
      <Input
        value={query}
        onChangeText={onQueryChange}
        onSubmitEditing={() => onAdd(query)}
        placeholder={placeholder}
        aria-label={label}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="done"
        submitBehavior="submit"
        className="h-12"
      />
      {suggestions.length > 0 ? (
        <View className="flex-row flex-wrap gap-2">
          {suggestions.map((tag) => (
            <Chip key={tag.toLowerCase()} label={`+ ${tag}`} onPress={() => onAdd(tag)} />
          ))}
        </View>
      ) : null}
    </View>
  )
}

export { TagInput }
export type { TagInputProps }
