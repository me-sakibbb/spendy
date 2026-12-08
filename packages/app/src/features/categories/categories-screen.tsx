import { isOtherLabel } from '@spendy/core'
import { Button, cn, Icon, Screen, ScreenHeader, SegmentedControl, Text } from '@spendy/ui'
import { useEffect, useMemo, useRef, useState } from 'react'
import { PanResponder, View } from 'react-native'

import type { Category } from '../../data/ledger'
import { useAppRouter } from '../../lib/navigation'
import { ROUTES } from '../../lib/routes'
import { useHaptics } from '../../provider/services'
import { IconButton, LoadingBlock, RetryBlock } from '../accounts/components'
import { FormError } from '../auth/components'
import { KIND_OPTIONS } from '../transactions/form-hooks'
import { CategoryRow, ReorderButtons } from './components'
import { useCategoriesScreen } from './hooks'

type Bounds = { y: number; height: number }

type DragState = {
  childId: string
  fromParentId: string
  dy: number
  targetParentId: string | null
}

function findTargetParent(
  boundsMap: ReadonlyMap<string, Bounds>,
  centerY: number,
): string | null {
  for (const [parentId, b] of boundsMap) {
    if (centerY >= b.y && centerY <= b.y + b.height) return parentId
  }
  return null
}

function DraggableSubcategoryRow({
  child,
  isFirst,
  isLast,
  dragState,
  onStartDrag,
  onDragMove,
  onEndDrag,
  onLayoutRow,
  onMoveUp,
  onMoveDown,
}: {
  child: Category
  isFirst: boolean
  isLast: boolean
  dragState: DragState | null
  onStartDrag: (child: Category) => void
  onDragMove: (dy: number) => void
  onEndDrag: () => void
  onLayoutRow: (childId: string, bounds: Bounds) => void
  onMoveUp: () => void
  onMoveDown: () => void
}) {
  const isDragging = dragState?.childId === child.id
  const childRef = useRef(child)
  const callbacksRef = useRef({ onStartDrag, onDragMove, onEndDrag })

  useEffect(() => {
    childRef.current = child
    callbacksRef.current = { onStartDrag, onDragMove, onEndDrag }
  }, [child, onStartDrag, onDragMove, onEndDrag])

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_evt, gesture) =>
          Math.abs(gesture.dy) > 6 && Math.abs(gesture.dy) >= Math.abs(gesture.dx),
        onPanResponderGrant: () => callbacksRef.current.onStartDrag(childRef.current),
        onPanResponderMove: (_evt, gesture) => callbacksRef.current.onDragMove(gesture.dy),
        onPanResponderRelease: () => callbacksRef.current.onEndDrag(),
        onPanResponderTerminate: () => callbacksRef.current.onEndDrag(),
        onPanResponderTerminationRequest: () => false,
      }),
    [],
  )

  return (
    <View
      onLayout={(e) => {
        const { y, height } = e.nativeEvent.layout
        onLayoutRow(child.id, { y, height })
      }}
      style={isDragging ? { transform: [{ translateY: dragState.dy }], zIndex: 50 } : undefined}
      className={cn(isDragging && 'opacity-90')}
      {...panResponder.panHandlers}
    >
      <View className="flex-row items-center gap-2">
        <View className="text-muted-foreground pl-1">
          <Icon name="arrow-up-down" size={16} className="text-muted-foreground" />
        </View>
        <View className="flex-1">
          <CategoryRow
            category={child}
            side={
              <ReorderButtons
                name={child.name}
                isFirst={isFirst}
                isLast={isLast}
                onUp={onMoveUp}
                onDown={onMoveDown}
              />
            }
          />
        </View>
      </View>
    </View>
  )
}

/** Manage categories (F14), opened from Settings. Route /categories on both apps. */
export function CategoriesScreen() {
  const router = useAppRouter()
  const haptics = useHaptics()
  const screen = useCategoriesScreen()
  const { groups, expanded, reorder } = screen
  const parents = groups.map((g) => g.parent)

  const [dragState, setDragState] = useState<DragState | null>(null)
  const dragRef = useRef<DragState | null>(null)
  const groupBoundsRef = useRef<Map<string, Bounds>>(new Map())
  const childListOffsetRef = useRef<Map<string, number>>(new Map())
  const childRowBoundsRef = useRef<Map<string, Bounds>>(new Map())

  const updateDrag = (next: DragState | null) => {
    dragRef.current = next
    setDragState(next)
  }

  const handleStartDrag = (child: Category) => {
    if (!child.parentId) return
    haptics.tap()
    updateDrag({
      childId: child.id,
      fromParentId: child.parentId,
      dy: 0,
      targetParentId: child.parentId,
    })
  }

  const handleDragMove = (dy: number) => {
    const current = dragRef.current
    if (!current) return
    const groupBounds = groupBoundsRef.current.get(current.fromParentId)
    const listOffset = childListOffsetRef.current.get(current.fromParentId) ?? 0
    const rowBounds = childRowBoundsRef.current.get(current.childId)
    let targetParentId: string | null = current.fromParentId
    if (groupBounds && rowBounds) {
      const centerY = groupBounds.y + listOffset + rowBounds.y + rowBounds.height / 2 + dy
      targetParentId = findTargetParent(groupBoundsRef.current, centerY)
    }
    if (targetParentId !== current.targetParentId) {
      haptics.tap()
    }
    updateDrag({ ...current, dy, targetParentId })
  }

  const handleEndDrag = () => {
    const current = dragRef.current
    updateDrag(null)
    if (!current) return
    const { childId, fromParentId, targetParentId } = current
    if (targetParentId && targetParentId !== fromParentId) {
      reorder.moveParent(childId, targetParentId)
      if (!expanded.isExpanded(targetParentId)) {
        expanded.toggle(targetParentId)
      }
      haptics.success()
    }
  }

  return (
    <Screen className="gap-6">
      <ScreenHeader
        title="Categories"
        onBack={() => router.back(ROUTES.settings)}
        action={
          groups.length > 0 ? (
            <Button
              variant="ghost"
              size="sm"
              onPress={reorder.isReordering ? reorder.done : reorder.start}
            >
              <Text className="text-link font-semibold">
                {reorder.isReordering ? 'Done' : 'Reorder'}
              </Text>
            </Button>
          ) : null
        }
      />

      <SegmentedControl
        label="Category type"
        options={KIND_OPTIONS}
        value={screen.kind}
        onChange={screen.setKind}
      />

      {screen.isPending ? (
        <LoadingBlock />
      ) : screen.isError ? (
        <RetryBlock message="Couldn't load your categories." onRetry={screen.refetch} />
      ) : (
        <>
          <View className="gap-2.5">
            {reorder.isReordering ? (
              <Text className="text-muted-foreground text-xs">
                Drag a subcategory onto another parent to move it, or use arrows to reorder.
              </Text>
            ) : null}
            <FormError message={reorder.error} />
            {groups.map(({ parent, children }, i) => {
              const open = children.length > 0 && expanded.isExpanded(parent.id)
              const isParentOther = isOtherLabel(parent.name, parent.systemKey)
              const nextParent = groups[i + 1]?.parent
              const isBeforeOther = Boolean(
                nextParent && isOtherLabel(nextParent.name, nextParent.systemKey),
              )
              const isDropTarget =
                Boolean(dragState) &&
                dragState?.targetParentId === parent.id &&
                dragState?.fromParentId !== parent.id

              return (
                <View
                  key={parent.id}
                  onLayout={(e) => {
                    const { y, height } = e.nativeEvent.layout
                    groupBoundsRef.current.set(parent.id, { y, height })
                  }}
                  className={cn(
                    'gap-2.5 rounded-xl',
                    isDropTarget && 'border-primary bg-primary/10 border p-1.5',
                  )}
                >
                  <CategoryRow
                    category={parent}
                    subtitle={
                      children.length > 0
                        ? `${children.length} ${children.length === 1 ? 'subcategory' : 'subcategories'}`
                        : undefined
                    }
                    onPress={
                      reorder.isReordering
                        ? undefined
                        : () => router.push(ROUTES.category(parent.id))
                    }
                    side={
                      reorder.isReordering ? (
                        <ReorderButtons
                          name={parent.name}
                          isFirst={isParentOther || i === 0}
                          isLast={isParentOther || isBeforeOther || i === groups.length - 1}
                          onUp={() => reorder.moveUp(parents, parent.id)}
                          onDown={() => reorder.moveDown(parents, parent.id)}
                        />
                      ) : children.length > 0 ? (
                        <IconButton
                          icon={open ? 'chevron-up' : 'chevron-down'}
                          label={`${open ? 'Hide' : 'Show'} ${parent.name} subcategories`}
                          onPress={() => expanded.toggle(parent.id)}
                        />
                      ) : (
                        /* Keeps every row the same width as those with a button. */
                        <View className="w-11" />
                      )
                    }
                  />
                  {open ? (
                    <View
                      className="gap-2.5 pl-6"
                      onLayout={(e) => {
                        childListOffsetRef.current.set(parent.id, e.nativeEvent.layout.y)
                      }}
                    >
                      {children.map((child, j) => {
                        const isChildOther = isOtherLabel(child.name, child.systemKey)
                        const nextChild = children[j + 1]
                        const isChildBeforeOther = Boolean(
                          nextChild && isOtherLabel(nextChild.name, nextChild.systemKey),
                        )

                        if (reorder.isReordering) {
                          return (
                            <DraggableSubcategoryRow
                              key={child.id}
                              child={child}
                              isFirst={isChildOther || j === 0}
                              isLast={
                                isChildOther || isChildBeforeOther || j === children.length - 1
                              }
                              dragState={dragState}
                              onStartDrag={handleStartDrag}
                              onDragMove={handleDragMove}
                              onEndDrag={handleEndDrag}
                              onLayoutRow={(id, b) => childRowBoundsRef.current.set(id, b)}
                              onMoveUp={() => reorder.moveUp(children, child.id)}
                              onMoveDown={() => reorder.moveDown(children, child.id)}
                            />
                          )
                        }

                        return (
                          <CategoryRow
                            key={child.id}
                            category={child}
                            onPress={() => router.push(ROUTES.category(child.id))}
                            side={<View className="w-11" />}
                          />
                        )
                      })}
                    </View>
                  ) : null}
                </View>
              )
            })}
            {groups.length === 0 ? (
              <Text className="text-muted-foreground">No categories of this type yet.</Text>
            ) : null}
          </View>

          {!reorder.isReordering ? (
            <View className="gap-3">
              <Button
                className="gap-2"
                onPress={() => router.push(ROUTES.categoryNew(screen.kind))}
              >
                <Icon name="plus" size={20} className="text-primary-foreground" />
                <Text>Add category</Text>
              </Button>
              {screen.archivedCount > 0 ? (
                <Button variant="secondary" onPress={() => router.push(ROUTES.categoriesArchived)}>
                  <Text>Archived ({screen.archivedCount})</Text>
                </Button>
              ) : null}
            </View>
          ) : null}
        </>
      )}
    </Screen>
  )
}
