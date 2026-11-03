import * as React from 'react'
import { AccessibilityInfo } from 'react-native'

/** True while the OS asks for reduced motion; animations then jump to their end state. */
export function useReduceMotion() {
  const [reduce, setReduce] = React.useState(false)

  React.useEffect(() => {
    let mounted = true
    AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => {
        if (mounted) setReduce(value)
      })
      .catch(() => undefined)
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce)
    return () => {
      mounted = false
      sub.remove()
    }
  }, [])

  return reduce
}
