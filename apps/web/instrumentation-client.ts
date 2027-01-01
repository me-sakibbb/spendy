import posthog from 'posthog-js'

const projectToken = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN
const posthogHost = process.env.NEXT_PUBLIC_POSTHOG_HOST ?? 'https://us.i.posthog.com'
const shouldInitPostHog =
  process.env.NODE_ENV === 'production' || process.env.NEXT_PUBLIC_POSTHOG_ENABLE_DEV === 'true'

if (shouldInitPostHog && projectToken) {
  posthog.init(projectToken, {
    api_host: posthogHost,
    defaults: '2025-05-24',
    capture_exceptions: true,
    session_recording: {
      maskAllInputs: true,
    },
    tracing_headers: [window.location.hostname],
    debug: process.env.NODE_ENV === 'development',
  })
} else if (shouldInitPostHog && process.env.NODE_ENV === 'development') {
  console.warn('NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN is not set; PostHog analytics disabled.')
}
