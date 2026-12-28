/** Web side of SpendyLogo: plain inline SVG, so the web bundle skips react-native-svg. */
export function SpendyLogo({ size = 48 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 512 512" aria-hidden="true">
      <g transform="rotate(-11 240 160)">
        <rect
          x="116"
          y="72"
          width="260"
          height="148"
          rx="26"
          fill="#FFFFFF"
          stroke="#CBE0D5"
          strokeWidth="6"
        />
      </g>
      <g transform="rotate(-4 256 175)">
        <rect x="136" y="98" width="260" height="148" rx="26" fill="#3DDC97" />
      </g>
      <rect
        x="76"
        y="176"
        width="360"
        height="250"
        rx="46"
        fill="#0B0F0E"
        stroke="#232C29"
        strokeWidth="8"
      />
      <rect x="292" y="262" width="144" height="78" rx="39" fill="#0E7A4F" />
      <circle cx="332" cy="301" r="18" fill="#FFFFFF" />
    </svg>
  )
}
