/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/**/*.{ts,tsx}', '../../packages/{app,ui}/src/**/*.{ts,tsx}'],
  presets: [require('@spendy/config/tailwind')],
  important: 'html',
}
