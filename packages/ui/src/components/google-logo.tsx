import Svg, { Path } from 'react-native-svg'

import { GOOGLE_LOGO_PATHS } from './google-logo-paths'

/** Google's multicolor "G" (brand colors are mandated by Google's sign-in guidelines). */
export function GoogleLogo({ size = 20 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48" accessibilityElementsHidden>
      {GOOGLE_LOGO_PATHS.map(({ fill, d }) => (
        <Path key={fill} fill={fill} d={d} />
      ))}
    </Svg>
  )
}
