import { supabase } from './supabase'

const PHOTO_BUCKET = 'photos'
const PHOTO_FOLDERS = ['observation', 'site'] as const

/** Supprime (au mieux) les photos de l'utilisateur dans le Storage : photos/{type}/{userId}/... */
async function deleteUserPhotos(userId: string): Promise<void> {
  for (const folder of PHOTO_FOLDERS) {
    const prefix = `${folder}/${userId}`
    // Pagination simple : 100 fichiers à la fois jusqu'à ce que le dossier soit vide.
    for (let guard = 0; guard < 50; guard++) {
      const { data, error } = await supabase.storage.from(PHOTO_BUCKET).list(prefix, { limit: 100 })
      if (error || !data || data.length === 0) break
      const paths = data.filter((f) => f.name).map((f) => `${prefix}/${f.name}`)
      if (paths.length === 0) break
      const { error: removeError } = await supabase.storage.from(PHOTO_BUCKET).remove(paths)
      if (removeError) break
    }
  }
}

export type DeleteAccountResult =
  | { ok: true; message?: undefined; notConfigured?: undefined }
  | { ok: false; message: string; notConfigured?: boolean }

/**
 * Supprime définitivement le compte connecté et ses données
 * (photos, observations, sites, intérêts, votes, profil, compte d'authentification).
 * S'appuie sur la fonction SQL public.delete_my_account()
 * (supabase/migrations/20261129120000_securite_rls_admin_et_suppression_compte.sql).
 */
export async function deleteMyAccount(): Promise<DeleteAccountResult> {
  const { data: sessionData } = await supabase.auth.getSession()
  const user = sessionData.session?.user
  if (!user) return { ok: false, message: 'Vous devez être connecté pour supprimer votre compte.' }

  try {
    await deleteUserPhotos(user.id)
  } catch {
    // Les photos orphelines ne bloquent pas la suppression du compte.
  }

  const { error } = await supabase.rpc('delete_my_account')
  if (error) {
    const missing = error.code === 'PGRST202' || /delete_my_account/i.test(error.message ?? '')
    return {
      ok: false,
      notConfigured: missing,
      message: missing
        ? 'La suppression automatique n’est pas encore disponible. Utilisez la demande par email ci-dessous.'
        : `La suppression a échoué : ${error.message}`,
    }
  }

  await supabase.auth.signOut().catch(() => undefined)
  try {
    localStorage.clear()
    sessionStorage.clear()
  } catch {
    // stockage indisponible : rien à nettoyer
  }
  return { ok: true }
}
