import { GOOGLE_LOGO_PATHS } from './google-logo-paths'

/** Web side of GoogleLogo: plain inline SVG, so the web bundle skips react-native-svg. */
export function GoogleLogo({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true">
      {GOOGLE_LOGO_PATHS.map(({ fill, d }) => (
        <path key={fill} fill={fill} d={d} />
      ))}
    </svg>
  )
}
