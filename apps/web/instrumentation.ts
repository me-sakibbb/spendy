import { OTLPLogExporter } from '@opentelemetry/exporter-logs-otlp-http'
import { resourceFromAttributes } from '@opentelemetry/resources'
import { BatchLogRecordProcessor, LoggerProvider } from '@opentelemetry/sdk-logs'

const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN
const host = process.env.NEXT_PUBLIC_POSTHOG_HOST

const exporter =
  process.env.NODE_ENV === 'production' && token && host
    ? new OTLPLogExporter({
        url: new URL('/i/v1/logs', host).toString(),
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
      })
    : null

/** Dedicated provider: only log records emitted through posthog-logs.ts leave this application. */
export const loggerProvider = new LoggerProvider({
  resource: resourceFromAttributes({ 'service.name': 'spendy-web' }),
  processors: exporter ? [new BatchLogRecordProcessor({ exporter })] : [],
})

export function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return

  if (process.env.NODE_ENV === 'production' && (!token || !host)) {
    const variable = !token ? 'NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN' : 'NEXT_PUBLIC_POSTHOG_HOST'
    console.warn(
      `${variable} variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once ${variable} is configured`,
    )
  }
}
