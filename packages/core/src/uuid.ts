/**
 * UUID v7 (RFC 9562): 48-bit Unix ms timestamp, then random bits, so ids sort by creation time
 * and can be made on the device while offline (system-design 4). The caller passes the random
 * bytes so this package stays free of platform APIs (crypto.getRandomValues / expo-crypto).
 */
export function uuidv7(randomBytes: Uint8Array, nowMs: number = Date.now()): string {
  if (randomBytes.length < 10) throw new Error('uuidv7 needs at least 10 random bytes')

  const bytes = new Uint8Array(16)
  let time = BigInt(Math.floor(nowMs))
  for (let i = 5; i >= 0; i--) {
    bytes[i] = Number(time & 0xffn)
    time >>= 8n
  }
  bytes.set(randomBytes.subarray(0, 10), 6)
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x70 // version 7
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80 // RFC 4122 variant

  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}
