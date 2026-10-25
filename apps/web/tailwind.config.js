/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/**/*.{ts,tsx}', '../../packages/{app,ui}/src/**/*.{ts,tsx}'],
  presets: [require('@spendy/config/tailwind')],
  important: 'html',
  theme: {
    extend: {
      // next/font exposes Manrope under a generated name through this variable.
      fontFamily: { sans: ['var(--font-manrope)', 'system-ui', 'sans-serif'] },
    },
  },
}
