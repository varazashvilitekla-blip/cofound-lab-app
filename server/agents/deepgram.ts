/**
 * Deepgram pre-recorded transcription for Agent 3 voice input (SPEC §9).
 * The API key is server-side only; the browser never sees it.
 */
export interface Transcript {
  transcript: string
  confidence: number
  duration: number
}

export class VoiceError extends Error {
  constructor(
    message: string,
    readonly status = 502,
    readonly code = 'voice_failed',
  ) {
    super(message)
    this.name = 'VoiceError'
  }
}

export function isVoiceConfigured(): boolean {
  return Boolean(process.env.DEEPGRAM_API_KEY?.trim())
}

const LISTEN_URL = 'https://api.deepgram.com/v1/listen?model=nova-3&language=ka&smart_format=true'

export async function transcribeAudio(audio: Buffer, contentType: string): Promise<Transcript> {
  const key = process.env.DEEPGRAM_API_KEY?.trim()
  if (!key) throw new VoiceError('voice_not_configured', 503, 'voice_not_configured')

  let response: Response
  try {
    response = await fetch(LISTEN_URL, {
      method: 'POST',
      headers: {
        authorization: `Token ${key}`,
        'content-type': contentType || 'audio/webm',
      },
      body: new Uint8Array(audio),
      signal: AbortSignal.timeout(45_000),
    })
  } catch {
    throw new VoiceError('voice_unreachable', 502, 'voice_failed')
  }

  if (response.status === 401 || response.status === 403) {
    throw new VoiceError('voice_unauthorized', 503, 'voice_unauthorized')
  }
  if (!response.ok) {
    const body = await response.text().catch(() => '')
    console.error('[voice] deepgram failed:', response.status, body.slice(0, 200))
    throw new VoiceError(`voice_${response.status}`, 502, 'voice_failed')
  }

  const data = (await response.json()) as {
    metadata?: { duration?: number }
    results?: {
      channels?: Array<{ alternatives?: Array<{ transcript?: string; confidence?: number }> }>
    }
  }

  const alternative = data.results?.channels?.[0]?.alternatives?.[0]
  return {
    transcript: (alternative?.transcript ?? '').trim(),
    confidence: Number(alternative?.confidence ?? 0),
    duration: Number(data.metadata?.duration ?? 0),
  }
}
