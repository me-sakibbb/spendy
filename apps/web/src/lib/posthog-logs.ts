import { SeverityNumber } from '@opentelemetry/api-logs'
import { after } from 'next/server'

import { loggerProvider } from '../../instrumentation'

const logger = loggerProvider.getLogger('posthog-integration')

type LogAttributes = Record<string, string | number | boolean>

/** Emits only purpose-written PostHog integration logs with non-sensitive attributes. */
export function logPostHogInfo(message: string, attributes: LogAttributes) {
  logger.emit({ body: message, severityNumber: SeverityNumber.INFO, attributes })
}

/** Route handlers flush after their response, so log delivery never delays the user response. */
export function flushPostHogLogsAfterResponse() {
  after(() => loggerProvider.forceFlush().catch(() => {}))
}
