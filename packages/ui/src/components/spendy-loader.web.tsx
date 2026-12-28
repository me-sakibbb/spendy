import * as React from 'react'

import { cn } from '../lib/utils'

type SpendyLoaderProps = {
  variant?: 'splash' | 'inline'
  size?: number
  label?: string
  className?: string
}

function AnimatedWalletSvg({ size, clipId }: { size: number; clipId: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 512 512"
      style={{ overflow: 'visible', display: 'block' }}
      aria-hidden="true"
    >
      <defs>
        <clipPath id={clipId}>
          <rect x={-80} y={-120} width={672} height={318} />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clipId})`}>
        <g className="spendy-card-white">
          <g transform="rotate(-11 240 160)">
            <rect
              x={116}
              y={72}
              width={260}
              height={148}
              rx={26}
              fill="#FFFFFF"
              stroke="#CBE0D5"
              strokeWidth={6}
            />
          </g>
        </g>
        <g className="spendy-card-mint">
          <g transform="rotate(-4 256 175)">
            <rect x={136} y={98} width={260} height={148} rx={26} fill="#3DDC97" />
          </g>
        </g>
      </g>
      <rect
        x={76}
        y={176}
        width={360}
        height={250}
        rx={46}
        fill="#0B0F0E"
        stroke="#232C29"
        strokeWidth={8}
      />
      <g className="spendy-clasp-group">
        <rect x={292} y={262} width={144} height={78} rx={39} fill="#0E7A4F" />
        <circle cx={332} cy={301} r={18} fill="#FFFFFF" />
      </g>
    </svg>
  )
}

/** Animated Spendy wallet & card loader (Web): #5 Peacock Fan + Clasp Snap -> Slide Left & Wordmark Reveal. */
export function SpendyLoader({ variant = 'splash', size, label, className }: SpendyLoaderProps) {
  const clipId = React.useId()

  if (variant === 'inline') {
    const iconSize = size ?? 32
    return (
      <div
        className={cn('spendy-loader-inline inline-flex items-center gap-2.5', className)}
        role="status"
        aria-label={label ?? 'Loading'}
      >
        <AnimatedWalletSvg size={iconSize} clipId={clipId} />
        {label ? (
          <span className="text-muted-foreground font-sans text-sm font-medium">{label}</span>
        ) : null}
      </div>
    )
  }

  const iconSize = size ?? 78
  const centerShift = Math.round((iconSize / 78) * 106)
  const wordmarkSize = Math.round(iconSize * 0.385)
  const wordmarkTop = Math.round(iconSize * 0.04)
  const taglineSize = Math.round(iconSize * 0.167)

  return (
    <div
      className={cn('spendy-loader-splash inline-flex items-center gap-3.5', className)}
      style={{ '--spendy-center-shift': `${centerShift}px` } as React.CSSProperties}
      role="status"
      aria-label="Loading Spendy"
    >
      <div className="spendy-logo-mover shrink-0">
        <AnimatedWalletSvg size={iconSize} clipId={clipId} />
      </div>
      <div className="overflow-hidden pr-0.5" style={{ paddingTop: wordmarkTop }}>
        <span
          className="spendy-wordmark text-foreground block font-sans font-semibold tracking-tight"
          style={{ fontSize: wordmarkSize, lineHeight: 1.08 }}
        >
          Spendy
        </span>
        <span
          className="spendy-tagline text-link block whitespace-nowrap font-sans font-semibold"
          style={{ fontSize: taglineSize, marginTop: 3 }}
        >
          What can I still spend today?
        </span>
      </div>
    </div>
  )
}

export type { SpendyLoaderProps }
