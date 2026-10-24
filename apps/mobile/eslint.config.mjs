import base from '@spendy/config/eslint'

export default [
  ...base,
  { ignores: ['babel.config.js', 'metro.config.js', 'tailwind.config.js', 'jest.config.js'] },
]
