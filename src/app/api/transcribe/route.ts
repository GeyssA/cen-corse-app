import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { getWhisperPrompt } from '@/lib/voiceObservationParser'

const GROQ_URL = 'https://api.groq.com/openai/v1/audio/transcriptions'
const OPENAI_URL = 'https://api.openai.com/v1/audio/transcriptions'
/** Limite de l'API Whisper (Groq/OpenAI) : 25 Mo. */
const MAX_AUDIO_BYTES = 25 * 1024 * 1024

/** Vérifie le jeton Supabase envoyé par l'app (Authorization: Bearer <access_token>). */
async function isAuthenticated(request: NextRequest): Promise<boolean> {
  const header = request.headers.get('authorization') ?? ''
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : ''
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!token || !url || !anonKey) return false
  const supabase = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const { data, error } = await supabase.auth.getUser(token)
  return !error && Boolean(data.user)
}

/**
 * POST /api/transcribe
 * Reçoit un fichier audio, appelle Whisper (Groq gratuit ou OpenAI), retourne le texte.
 * Réservé aux utilisateurs connectés (évite qu'un tiers consomme le quota de la clé API).
 * Variables d'environnement : GROQ_API_KEY (gratuit, prioritaire) ou OPENAI_API_KEY
 */
export async function POST(request: NextRequest) {
  if (!(await isAuthenticated(request))) {
    return NextResponse.json({ error: 'Connexion requise pour la reconnaissance vocale.' }, { status: 401 })
  }

  const groqKey = process.env.GROQ_API_KEY
  const openAiKey = process.env.OPENAI_API_KEY
  const useGroq = Boolean(groqKey)
  const apiKey = groqKey ?? openAiKey

  if (!apiKey) {
    return NextResponse.json(
      { error: 'Reconnaissance vocale non configurée (ajoutez GROQ_API_KEY ou OPENAI_API_KEY dans .env.local).' },
      { status: 503 }
    )
  }

  try {
    const formData = await request.formData()
    const file = formData.get('file') ?? formData.get('audio')
    if (!file || !(file instanceof Blob)) {
      return NextResponse.json(
        { error: 'Fichier audio manquant (envoyez un champ "file" ou "audio").' },
        { status: 400 }
      )
    }

    const blob = file as Blob
    if (blob.size === 0) {
      return NextResponse.json(
        { error: 'Fichier audio vide.' },
        { status: 400 }
      )
    }
    if (blob.size > MAX_AUDIO_BYTES) {
      return NextResponse.json(
        { error: 'Enregistrement trop long (25 Mo maximum).' },
        { status: 413 }
      )
    }

    const url = useGroq ? GROQ_URL : OPENAI_URL
    const body = new FormData()
    body.append('file', blob, 'audio.webm')
    body.append('model', useGroq ? 'whisper-large-v3-turbo' : 'whisper-1')
    body.append('language', 'fr')
    const prompt = getWhisperPrompt()
    if (prompt) body.append('prompt', prompt)

    const res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}` },
      body,
    })

    if (!res.ok) {
      const errBody = await res.text()
      const message =
        res.status === 401
          ? 'Clé API invalide.'
          : res.status === 429
            ? 'Quota dépassé. Réessayez plus tard.'
            : errBody || res.statusText
      return NextResponse.json({ error: message }, { status: res.status })
    }

    const data = (await res.json()) as { text?: string }
    const text = typeof data?.text === 'string' ? data.text.trim() : ''
    return NextResponse.json({ text })
  } catch (e) {
    console.error('[transcribe]', e)
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Erreur lors de la transcription.' },
      { status: 500 }
    )
  }
}

/**
 * GET /api/transcribe
 * Indique si la transcription Whisper est disponible (GROQ_API_KEY ou OPENAI_API_KEY).
 */
export async function GET() {
  const available = Boolean(process.env.GROQ_API_KEY || process.env.OPENAI_API_KEY)
  return NextResponse.json({ available })
}
