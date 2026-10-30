import { Toast } from '@spendy/ui'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

type ToastMessage = {
  message: string
  actionLabel?: string
  onAction?: () => void
}

type ToastApi = {
  /** Shows one toast, replacing any current one; it hides itself after a few seconds. */
  show: (toast: ToastMessage) => void
  hide: () => void
}

const TOAST_MS = 5000
/** Clears the ~68px tab bar plus breathing room. */
const BOTTOM_OFFSET = 88

const ToastContext = createContext<ToastApi | null>(null)

/** App-wide toast host, so a toast (e.g. Undo after delete) survives navigating back. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<(ToastMessage & { key: number }) | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const insets = useSafeAreaInsets()

  const hide = useCallback(() => {
    if (timer.current) clearTimeout(timer.current)
    setToast(null)
  }, [])

  const show = useCallback((next: ToastMessage) => {
    if (timer.current) clearTimeout(timer.current)
    setToast({ ...next, key: Date.now() })
    timer.current = setTimeout(() => setToast(null), TOAST_MS)
  }, [])

  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), [])

  const api = useMemo(() => ({ show, hide }), [show, hide])

  return (
    <ToastContext.Provider value={api}>
      <View className="flex-1">
        {children}
        {toast ? (
          <View
            pointerEvents="box-none"
            className="absolute inset-x-0 items-center px-5"
            style={{ bottom: BOTTOM_OFFSET + insets.bottom }}
          >
            <Toast
              key={toast.key}
              className="w-full max-w-md"
              message={toast.message}
              actionLabel={toast.actionLabel}
              onAction={
                toast.onAction
                  ? () => {
                      hide()
                      toast.onAction?.()
                    }
                  : undefined
              }
            />
          </View>
        ) : null}
      </View>
    </ToastContext.Provider>
  )
}

export function useToast() {
  const value = useContext(ToastContext)
  if (!value) throw new Error('useToast must be used inside <SpendyProvider>')
  return value
}
