// Expo configures Metro for monorepos automatically (SDK 55+); only NativeWind is added here.
const { getDefaultConfig } = require('expo/metro-config')
const { withNativeWind } = require('nativewind/metro')

const config = getDefaultConfig(__dirname)

module.exports = withNativeWind(config, { input: './src/global.css' })
