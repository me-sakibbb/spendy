import * as React from 'react'
import { RefreshControl, ScrollView, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import {
  useKeyboardOffset,
  useScrollFocusedInput,
  type ScrollViewRef,
} from '../lib/use-keyboard-offset'
import { cn } from '../lib/utils'

type ScreenProps = {
  children: React.ReactNode
  /** Pinned below the scrolling content, e.g. primary actions. */
  footer?: React.ReactNode
  className?: string
  /**
   * False for screens built around a virtualized list (FlatList), which scrolls itself and
   * must not sit inside a ScrollView. Children then fill the column without padding.
   */
  scroll?: boolean
  /** Pull to refresh on the scrolling screen (Android; ignored on web). */
  refreshing?: boolean
  onRefresh?: () => void
}

/**
 * Full-height screen with safe areas, keyboard avoidance and the 20px gutter.
 * Content is capped to a phone-sized column on wide web screens.
 */
function Screen({
  children,
  footer,
  className,
  scroll = true,
  refreshing = false,
  onRefresh,
}: ScreenProps) {
  const { offset: keyboardOffset, onLayout } = useKeyboardOffset()
  const scrollRef = React.useRef<ScrollViewRef>(null)
  const { onScroll, onViewportLayout } = useScrollFocusedInput(scrollRef, keyboardOffset)

  return (
    <SafeAreaView className="bg-background flex-1">
      <View
        onLayout={onLayout}
        className="flex-1"
        style={keyboardOffset > 0 ? { paddingBottom: keyboardOffset } : undefined}
      >
        {scroll ? (
          <ScrollView
            ref={scrollRef}
            className="flex-1"
            contentContainerClassName="grow"
            keyboardShouldPersistTaps="handled"
            onScroll={onScroll}
            onLayout={onViewportLayout}
            scrollEventThrottle={16}
            refreshControl={
              onRefresh ? (
                <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
              ) : undefined
            }
          >
            <View className={cn('w-full max-w-md flex-1 self-center px-5 py-6', className)}>
              {children}
            </View>
          </ScrollView>
        ) : (
          <View className={cn('w-full max-w-md flex-1 self-center', className)}>{children}</View>
        )}
        {footer ? <View className="w-full max-w-md self-center px-5 pb-4">{footer}</View> : null}
      </View>
    </SafeAreaView>
  )
}

export { Screen }
export type { ScreenProps }
