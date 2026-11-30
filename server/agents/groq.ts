/**
 * Minimal Groq (OpenAI-compatible) chat client with tool calling.
 * The API key never leaves the server.
 */

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions'

export interface ToolCall {
  id: string
  type: 'function'
  function: { name: string; arguments: string }
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string | null
  tool_calls?: ToolCall[]
  tool_call_id?: string
  name?: string
}

export interface ToolDefinition {
  type: 'function'
  function: {
    name: string
    description: string
    parameters: Record<string, unknown>
  }
}

export class GroqError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
    this.name = 'GroqError'
  }
}

export function isGroqConfigured(): boolean {
  return Boolean(process.env.GROQ_API_KEY?.trim())
}

/** Preferred model first, then stable fallbacks if the account lost access to it. */
function candidateModels(): string[] {
  const preferred = process.env.GROQ_MODEL?.trim()
  // gpt-oss-120b/20b are the models the Colab agents run on with this Groq account;
  // the llama models stay as a last resort.
  const defaults = ['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'llama-3.3-70b-versatile']
  const list = preferred ? [preferred, ...defaults] : defaults
  return [...new Set(list)]
}

export async function groqChat(
  messages: ChatMessage[],
  tools: ToolDefinition[],
  options: { temperature?: number; maxTokens?: number } = {},
): Promise<{ message: ChatMessage; model: string }> {
  const key = process.env.GROQ_API_KEY?.trim()
  if (!key) throw new GroqError('groq_not_configured', 503)

  let lastError: unknown = null

  for (const model of candidateModels()) {
    const payload: Record<string, unknown> = {
      model,
      messages,
      temperature: options.temperature ?? 0.2,
      max_tokens: options.maxTokens ?? 1200,
    }
    if (tools.length > 0) {
      payload.tools = tools
      payload.tool_choice = 'auto'
    }

    let response: Response
    try {
      response = await fetch(GROQ_URL, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${key}`,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(30_000),
      })
    } catch (error) {
      lastError = error
      continue
    }

    if (!response.ok) {
      const body = await response.text().catch(() => '')
      lastError = new GroqError(`groq_${response.status}: ${body.slice(0, 300)}`, response.status)
      // 404/400/422 usually mean this model is unavailable for the account.
      // 404/400/422: model unavailable for the account; 429: this model's free-tier
      // limit is used up, so the next (smaller) model may still answer.
      if ([400, 404, 422, 429].includes(response.status)) continue
      throw lastError
    }

    const data = (await response.json()) as { choices?: Array<{ message?: ChatMessage }> }
    const message = data.choices?.[0]?.message
    if (!message) {
      lastError = new GroqError('groq_empty_choice', 502)
      continue
    }
    return { message, model }
  }

  throw lastError instanceof Error ? lastError : new GroqError('groq_failed', 502)
}
