'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTheme } from '@/contexts/ThemeContext'
import { useAuth } from '@/contexts/AuthContext'
import { deleteMyAccount } from '@/lib/deleteAccount'

const CONTACT_EMAIL = 'arnaud.geyssels@cen-corse.org'
const MAILTO = `mailto:${CONTACT_EMAIL}?subject=Demande%20de%20suppression%20de%20compte%20CEN%20Corse`
const CONFIRM_WORD = 'SUPPRIMER'

export default function SuppressionComptePage() {
  const { theme } = useTheme()
  const { user } = useAuth()
  const router = useRouter()
  const isLight = theme === 'light'
  const muted = isLight ? 'text-slate-700' : 'text-slate-300'
  const card = isLight ? 'border-slate-200 bg-white' : 'border-white/10 bg-slate-900/70'

  const [confirmText, setConfirmText] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  const canDelete = confirmText.trim().toUpperCase() === CONFIRM_WORD && !deleting

  const handleDelete = async () => {
    if (!canDelete) return
    setDeleting(true)
    setError(null)
    const result = await deleteMyAccount()
    setDeleting(false)
    if (result.ok) {
      setDone(true)
      setTimeout(() => router.replace('/auth'), 2500)
      return
    }
    setError(result.message)
  }

  return (
    <div
      className={`min-h-screen w-full px-4 py-10 ${
        isLight
          ? 'bg-gradient-to-b from-slate-50 via-emerald-50/40 to-slate-100 text-slate-900'
          : 'bg-gradient-to-b from-slate-950 via-slate-900 to-slate-950 text-slate-100'
      }`}
      style={{ paddingTop: 'max(env(safe-area-inset-top, 0px), 2.5rem)' }}
    >
      <main className="mx-auto w-full max-w-2xl space-y-6">
        <section className={`rounded-2xl border p-6 shadow-sm ${card}`}>
          <h1 className="text-xl font-semibold sm:text-2xl">Suppression de compte</h1>

          {done ? (
            <p className={`mt-3 text-sm sm:text-base ${muted}`} role="status">
              Votre compte et vos données ont été supprimés. Vous allez être redirigé vers l’écran de connexion.
            </p>
          ) : user ? (
            <>
              <p className={`mt-3 text-sm sm:text-base ${muted}`}>
                La suppression est <strong>définitive</strong>. Elle efface :
              </p>
              <ul className={`mt-2 list-disc space-y-1 pl-5 text-sm sm:text-base ${muted}`}>
                <li>votre compte ({user.email}) et votre profil ;</li>
                <li>vos observations, vos sites et leurs photos ;</li>
                <li>vos inscriptions et votes sur les activités.</li>
              </ul>
              <label htmlFor="confirm-delete" className={`mt-5 block text-sm font-medium ${muted}`}>
                Pour confirmer, tapez <span className="font-mono font-semibold">{CONFIRM_WORD}</span>
              </label>
              <input
                id="confirm-delete"
                type="text"
                autoComplete="off"
                autoCapitalize="characters"
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
                className={`mt-2 w-full rounded-xl border px-4 py-3 text-base outline-none focus:ring-2 focus:ring-red-500 ${
                  isLight ? 'border-slate-300 bg-white text-slate-900' : 'border-white/15 bg-slate-950 text-white'
                }`}
                placeholder={CONFIRM_WORD}
              />
              {error && (
                <p className={`mt-3 rounded-lg bg-red-500/10 px-3 py-2 text-sm ${isLight ? 'text-red-700' : 'text-red-300'}`} role="alert">
                  {error}
                </p>
              )}
              <div className="mt-5 flex flex-col gap-3 sm:flex-row">
                <button
                  type="button"
                  onClick={handleDelete}
                  disabled={!canDelete}
                  className="inline-flex items-center justify-center rounded-xl bg-red-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {deleting ? 'Suppression en cours…' : 'Supprimer définitivement mon compte'}
                </button>
                <Link
                  href="/"
                  className={`inline-flex items-center justify-center rounded-xl border px-4 py-3 text-sm font-medium transition ${
                    isLight ? 'border-slate-300 hover:bg-slate-100' : 'border-white/20 hover:bg-white/10'
                  }`}
                >
                  Annuler
                </Link>
              </div>
            </>
          ) : (
            <>
              <p className={`mt-3 text-sm sm:text-base ${muted}`}>
                Connectez-vous à l’app puis ouvrez <strong>Menu → Supprimer mon compte</strong> pour supprimer
                immédiatement votre compte et vos données.
              </p>
              <div className="mt-5">
                <Link
                  href="/auth"
                  className="inline-flex items-center justify-center rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-emerald-700"
                >
                  Se connecter
                </Link>
              </div>
            </>
          )}
        </section>

        {!done && (
          <section className={`rounded-2xl border p-6 shadow-sm ${card}`}>
            <h2 className="text-base font-semibold">Vous ne pouvez pas vous connecter ?</h2>
            <p className={`mt-2 text-sm ${muted}`}>
              Envoyez une demande depuis l’adresse de votre compte à{' '}
              <a className="font-semibold underline" href={MAILTO}>
                {CONTACT_EMAIL}
              </a>{' '}
              avec l’objet « Demande de suppression de compte CEN Corse ». Nous la traiterons dans les meilleurs délais.
            </p>
          </section>
        )}
      </main>
    </div>
  )
}
