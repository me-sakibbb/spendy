import * as React from 'react'
import { Animated, Easing, View } from 'react-native'
import Svg, { Circle, G, Rect } from 'react-native-svg'

import { USE_NATIVE_DRIVER } from '../lib/native-driver'
import { useReduceMotion } from '../lib/reduce-motion'
import { cn } from '../lib/utils'
import { Text } from './text'

type SpendyLoaderProps = {
  variant?: 'splash' | 'inline'
  size?: number
  label?: string
  className?: string
}

/** Animated Spendy wallet & card loader (Native): #5 Peacock Fan + Clasp Snap -> Slide Left & Wordmark Reveal. */
export function SpendyLoader({ variant = 'splash', size, label, className }: SpendyLoaderProps) {
  const reduceMotion = useReduceMotion()
  const iconSize = size ?? (variant === 'inline' ? 32 : 78)
  const scale = iconSize / 512
  const centerShift = Math.round((iconSize / 78) * 106)

  const logoX = React.useRef(
    new Animated.Value(reduceMotion || variant === 'inline' ? 0 : centerShift),
  ).current
  const logoOpacity = React.useRef(
    new Animated.Value(reduceMotion || variant === 'inline' ? 1 : 0),
  ).current
  const textX = React.useRef(new Animated.Value(reduceMotion ? 0 : -18)).current
  const textOpacity = React.useRef(new Animated.Value(reduceMotion ? 1 : 0)).current
  const taglineY = React.useRef(new Animated.Value(reduceMotion ? 0 : 8)).current
  const taglineOpacity = React.useRef(new Animated.Value(reduceMotion ? 1 : 0)).current
  const claspX = React.useRef(new Animated.Value(0)).current
  const whiteY = React.useRef(new Animated.Value(0)).current
  const whiteRot = React.useRef(new Animated.Value(0)).current
  const mintY = React.useRef(new Animated.Value(0)).current
  const mintRot = React.useRef(new Animated.Value(0)).current

  React.useEffect(() => {
    if (reduceMotion) return

    if (variant === 'inline') {
      const idleLoop = Animated.loop(
        Animated.sequence([
          Animated.parallel([
            Animated.timing(whiteY, {
              toValue: -12 * scale,
              duration: 1100,
              easing: Easing.inOut(Easing.ease),
              useNativeDriver: USE_NATIVE_DRIVER,
            }),
            Animated.timing(whiteRot, {
              toValue: -2.5,
              duration: 1100,
              easing: Easing.inOut(Easing.ease),
              useNativeDriver: USE_NATIVE_DRIVER,
            }),
            Animated.timing(mintY, {
              toValue: -7 * scale,
              duration: 1100,
              easing: Easing.inOut(Easing.ease),
              useNativeDriver: USE_NATIVE_DRIVER,
            }),
            Animated.timing(mintRot, {
              toValue: 1.5,
              duration: 1100,
              easing: Easing.inOut(Easing.ease),
              useNativeDriver: USE_NATIVE_DRIVER,
            }),
          ]),
          Animated.parallel([
            Animated.timing(whiteY, {
              toValue: 0,
              duration: 1100,
              easing: Easing.inOut(Easing.ease),
              useNativeDriver: USE_NATIVE_DRIVER,
            }),
            Animated.timing(whiteRot, {
              toValue: 0,
              duration: 1100,
              easing: Easing.inOut(Easing.ease),
              useNativeDriver: USE_NATIVE_DRIVER,
            }),
            Animated.timing(mintY, {
              toValue: 0,
              duration: 1100,
              easing: Easing.inOut(Easing.ease),
              useNativeDriver: USE_NATIVE_DRIVER,
            }),
            Animated.timing(mintRot, {
              toValue: 0,
              duration: 1100,
              easing: Easing.inOut(Easing.ease),
              useNativeDriver: USE_NATIVE_DRIVER,
            }),
          ]),
        ]),
      )
      idleLoop.start()
      return () => idleLoop.stop()
    }

    const intro = Animated.sequence([
      Animated.timing(logoOpacity, {
        toValue: 1,
        duration: 240,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.parallel([
        Animated.timing(claspX, {
          toValue: 22 * scale,
          duration: 320,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(whiteY, {
          toValue: -22 * scale,
          duration: 420,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(whiteRot, {
          toValue: -11,
          duration: 420,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(mintY, {
          toValue: -12 * scale,
          duration: 440,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(mintRot, {
          toValue: 9,
          duration: 440,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ]),
      Animated.parallel([
        Animated.timing(whiteY, {
          toValue: 0,
          duration: 340,
          easing: Easing.inOut(Easing.cubic),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(whiteRot, {
          toValue: 0,
          duration: 340,
          easing: Easing.inOut(Easing.cubic),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(mintY, {
          toValue: 0,
          duration: 340,
          easing: Easing.inOut(Easing.cubic),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(mintRot, {
          toValue: 0,
          duration: 340,
          easing: Easing.inOut(Easing.cubic),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(claspX, {
          toValue: 0,
          duration: 340,
          easing: Easing.out(Easing.back(1.5)),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ]),
      Animated.parallel([
        Animated.timing(logoX, {
          toValue: 0,
          duration: 480,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(textX, {
          toValue: 0,
          duration: 480,
          easing: Easing.out(Easing.back(1.2)),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(textOpacity, {
          toValue: 1,
          duration: 380,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ]),
      Animated.delay(260),
      Animated.parallel([
        Animated.timing(taglineOpacity, {
          toValue: 1,
          duration: 420,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(taglineY, {
          toValue: 0,
          duration: 420,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ]),
    ])

    let idleLoop: Animated.CompositeAnimation | null = null
    intro.start(({ finished }) => {
      if (!finished) return
      idleLoop = Animated.loop(
        Animated.sequence([
          Animated.parallel([
            Animated.timing(whiteY, {
              toValue: -10 * scale,
              duration: 1300,
              easing: Easing.inOut(Easing.ease),
              useNativeDriver: USE_NATIVE_DRIVER,
            }),
            Animated.timing(whiteRot, {
              toValue: -2,
              duration: 1300,
              easing: Easing.inOut(Easing.ease),
              useNativeDriver: USE_NATIVE_DRIVER,
            }),
            Animated.timing(mintY, {
              toValue: -6 * scale,
              duration: 1300,
              easing: Easing.inOut(Easing.ease),
              useNativeDriver: USE_NATIVE_DRIVER,
            }),
          ]),
          Animated.parallel([
            Animated.timing(whiteY, {
              toValue: 0,
              duration: 1300,
              easing: Easing.inOut(Easing.ease),
              useNativeDriver: USE_NATIVE_DRIVER,
            }),
            Animated.timing(whiteRot, {
              toValue: 0,
              duration: 1300,
              easing: Easing.inOut(Easing.ease),
              useNativeDriver: USE_NATIVE_DRIVER,
            }),
            Animated.timing(mintY, {
              toValue: 0,
              duration: 1300,
              easing: Easing.inOut(Easing.ease),
              useNativeDriver: USE_NATIVE_DRIVER,
            }),
          ]),
        ]),
      )
      idleLoop.start()
    })

    return () => {
      intro.stop()
      idleLoop?.stop()
    }
  }, [
    claspX,
    logoOpacity,
    logoX,
    mintRot,
    mintY,
    reduceMotion,
    scale,
    taglineOpacity,
    taglineY,
    textOpacity,
    textX,
    variant,
    whiteRot,
    whiteY,
  ])

  const whiteRotate = whiteRot.interpolate({
    inputRange: [-15, 15],
    outputRange: ['-15deg', '15deg'],
  })
  const mintRotate = mintRot.interpolate({
    inputRange: [-15, 15],
    outputRange: ['-15deg', '15deg'],
  })

  const slotTop = Math.round(iconSize * 0.35)
  const slotClipHeight = Math.round(iconSize * (0.35 + 0.39))

  const walletMark = (
    <View style={{ width: iconSize, height: iconSize }}>
      {/* Pocket-slot clip mask so cards emerge cleanly from inside the wallet */}
      <View
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: -slotTop,
          height: slotClipHeight,
          overflow: 'hidden',
        }}
      >
        <Animated.View
          style={{
            position: 'absolute',
            left: 0,
            top: slotTop,
            width: iconSize,
            height: iconSize,
            transform: [{ translateY: whiteY }, { rotate: whiteRotate }],
          }}
        >
          <Svg width={iconSize} height={iconSize} viewBox="0 0 512 512">
            <G transform="rotate(-11 240 160)">
              <Rect
                x={116}
                y={72}
                width={260}
                height={148}
                rx={26}
                fill="#FFFFFF"
                stroke="#CBE0D5"
                strokeWidth={6}
              />
            </G>
          </Svg>
        </Animated.View>
        <Animated.View
          style={{
            position: 'absolute',
            left: 0,
            top: slotTop,
            width: iconSize,
            height: iconSize,
            transform: [{ translateY: mintY }, { rotate: mintRotate }],
          }}
        >
          <Svg width={iconSize} height={iconSize} viewBox="0 0 512 512">
            <G transform="rotate(-4 256 175)">
              <Rect x={136} y={98} width={260} height={148} rx={26} fill="#3DDC97" />
            </G>
          </Svg>
        </Animated.View>
      </View>

      {/* Midnight wallet body */}
      <Svg
        width={iconSize}
        height={iconSize}
        viewBox="0 0 512 512"
        style={{ position: 'absolute', left: 0, top: 0 }}
      >
        <Rect
          x={76}
          y={176}
          width={360}
          height={250}
          rx={46}
          fill="#0B0F0E"
          stroke="#232C29"
          strokeWidth={8}
        />
      </Svg>

      {/* Emerald clasp */}
      <Animated.View
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: iconSize,
          height: iconSize,
          transform: [{ translateX: claspX }],
        }}
      >
        <Svg width={iconSize} height={iconSize} viewBox="0 0 512 512">
          <Rect x={292} y={262} width={144} height={78} rx={39} fill="#0E7A4F" />
          <Circle cx={332} cy={301} r={18} fill="#FFFFFF" />
        </Svg>
      </Animated.View>
    </View>
  )

  if (variant === 'inline') {
    return (
      <View
        className={cn('flex-row items-center gap-2.5', className)}
        accessibilityRole="progressbar"
        accessibilityLabel={label ?? 'Loading'}
      >
        {walletMark}
        {label ? <Text className="text-muted-foreground text-sm font-medium">{label}</Text> : null}
      </View>
    )
  }

  return (
    <View
      className={cn('flex-row items-center gap-3.5', className)}
      accessibilityRole="progressbar"
      accessibilityLabel="Loading Spendy"
    >
      <Animated.View style={{ opacity: logoOpacity, transform: [{ translateX: logoX }] }}>
        {walletMark}
      </Animated.View>
      <View style={{ paddingTop: Math.round(iconSize * 0.04) }}>
        <Animated.View
          style={{
            opacity: textOpacity,
            transform: [{ translateX: textX }],
          }}
        >
          <Text
            className="text-foreground font-semibold tracking-tight"
            style={{
              fontSize: Math.round(iconSize * 0.385),
              lineHeight: Math.round(iconSize * 0.42),
            }}
          >
            Spendy
          </Text>
        </Animated.View>
        <Animated.View
          style={{
            opacity: taglineOpacity,
            transform: [{ translateY: taglineY }],
          }}
        >
          <Text
            className="text-link font-semibold"
            style={{ fontSize: Math.round(iconSize * 0.167), marginTop: 2 }}
          >
            What can I still spend today?
          </Text>
        </Animated.View>
      </View>
    </View>
  )
}

export type { SpendyLoaderProps }
