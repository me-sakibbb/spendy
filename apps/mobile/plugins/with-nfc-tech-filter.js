/* global require, module */
/* eslint-disable @typescript-eslint/no-require-imports */
const { withAndroidManifest } = require('@expo/config-plugins')

const TECH_DISCOVERED_ACTION = 'android.nfc.action.TECH_DISCOVERED'
const TECH_FILTER_RESOURCE = '@xml/nfc_tech_filter'

/**
 * Adds an Android NFC TECH_DISCOVERED intent filter + tech-list meta-data to the main
 * launcher Activity so tapping a Sony FeliCa (NfcF) card opens Spendy even when closed.
 */
function withNfcTechFilter(config) {
  return withAndroidManifest(config, (mod) => {
    const application = mod.modResults.manifest.application?.[0]
    if (!application || !Array.isArray(application.activity)) {
      return mod
    }

    const mainActivity =
      application.activity.find((act) => act.$?.['android:name'] === '.MainActivity') ??
      application.activity.find((act) =>
        (act['intent-filter'] ?? []).some((filter) =>
          (filter.action ?? []).some(
            (action) => action.$?.['android:name'] === 'android.intent.action.MAIN',
          ),
        ),
      )

    if (!mainActivity) {
      return mod
    }

    const intentFilters = mainActivity['intent-filter'] ?? []
    const hasTechFilter = intentFilters.some((filter) =>
      (filter.action ?? []).some((action) => action.$?.['android:name'] === TECH_DISCOVERED_ACTION),
    )

    if (!hasTechFilter) {
      intentFilters.push({
        action: [{ $: { 'android:name': TECH_DISCOVERED_ACTION } }],
        category: [{ $: { 'android:name': 'android.intent.category.DEFAULT' } }],
      })
      mainActivity['intent-filter'] = intentFilters
    }

    const metaData = mainActivity['meta-data'] ?? []
    const hasMetaData = metaData.some((item) => item.$?.['android:name'] === TECH_DISCOVERED_ACTION)

    if (!hasMetaData) {
      metaData.push({
        $: {
          'android:name': TECH_DISCOVERED_ACTION,
          'android:resource': TECH_FILTER_RESOURCE,
        },
      })
      mainActivity['meta-data'] = metaData
    }

    return mod
  })
}

module.exports = withNfcTechFilter
