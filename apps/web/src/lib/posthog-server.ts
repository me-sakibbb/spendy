import { PostHog } from 'posthog-node'

let client: PostHog | null | undefined
let missingConfigurationWarned = false

function getPostHogClient(): PostHog | null {
  if (client !== undefined) return client

  const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN
  const host = process.env.NEXT_PUBLIC_POSTHOG_HOST
  if (!token || !host) {
    if (process.env.NODE_ENV !== 'production' && !missingConfigurationWarned) {
      const variable = !token ? 'NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN' : 'NEXT_PUBLIC_POSTHOG_HOST'
      console.warn(
        `${variable} variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once ${variable} is configured`,
      )
      missingConfigurationWarned = true
    }
    client = null
    return client
  }

  client = new PostHog(token, {
    host,
    enableExceptionAutocapture: true,
    privacyMode: false,
    flushAt: 1,
    flushInterval: 0,
    requestTimeout: 2000,
    fetchRetryCount: 0,
  })
  return client
}

type AiMessage = {
  role: 'system' | 'user' | 'assistant'
  content: string
}

type AiGenerationProperties = {
  $ai_trace_id: string
  $ai_session_id: null
  $ai_span_id: string
  $ai_span_name: string
  $ai_model: string
  $ai_provider: 'gemini' | 'groq'
  $ai_input: AiMessage[]
  $ai_output_choices: AiMessage[]
  $ai_input_tokens?: number
  $ai_output_tokens?: number
  $ai_latency: number
  $ai_http_status: number
  $ai_stop_reason?: string
  $ai_temperature: number
  $ai_max_tokens: number
}

/** Captures a server-side action without allowing analytics delivery to delay the response. */
export async function captureServerEvent(
  distinctId: string,
  event: string,
  properties?: Record<string, string | number | boolean>,
) {
  const posthog = getPostHogClient()
  if (!posthog) return

  posthog.capture({ distinctId, event, properties })
  await posthog.flush().catch(() => {})
}

/** Captures one direct LLM call as an AI Observability generation. */
export async function captureAiGeneration(distinctId: string, properties: AiGenerationProperties) {
  const posthog = getPostHogClient()
  if (!posthog) return

  try {
    posthog.capture({ distinctId, event: '$ai_generation', properties })
    await posthog.flush().catch(() => {})
  } catch {
    // AI observability must not affect an otherwise successful provider response.
  }
}
