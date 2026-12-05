import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'


const SUPABASE_URL = window.SUPABASE_URL
const SUPABASE_ANON_KEY = window.SUPABASE_ANON_KEY

if (!SUPABASE_URL || !SUPABASE_ANON_KEY || SUPABASE_URL.includes('VOTRE') || SUPABASE_ANON_KEY.includes('VOTRE')) {
  console.warn('Configurez config.js avec votre URL et clé Supabase.')
}

const supabase = createClient(SUPABASE_URL || '', SUPABASE_ANON_KEY || '')

// Compte Supabase partagé du registre (rôle admin dans profiles) : la page ne demande que son mot de passe.
const VALIDATION_EMAIL = 'registre-validation@cen-corse.org'

const CORSICA_CENTER = [42.1, 9.1]

let observations = []
let sites = []
let mapInstance = null
let mapBaseLayers = {}
let clusterGroupObs = null
let clusterGroupSites = null
let layerGroupSitesLine = null
let obsMarkerById = new Map()
let siteMarkerById = new Map()
let siteLineById = new Map()
let mapFittedOnce = false

let filterObsText = ''
let filterSitesText = ''

const loginSection = document.getElementById('loginSection')
const dataSection = document.getElementById('dataSection')
const headerActions = document.getElementById('headerActions')
const loginForm = document.getElementById('loginForm')
const loginPasswordInput = document.getElementById('loginPassword')
const loginError = document.getElementById('loginError')
const loginSubmit = document.getElementById('loginSubmit')
const tbodyObservations = document.getElementById('tbodyObservations')
const theadObservations = document.getElementById('theadObservations')
const tbodySites = document.getElementById('tbodySites')
const theadSites = document.getElementById('theadSites')
const tabCountObs = document.getElementById('tabCountObs')
const tabCountSites = document.getElementById('tabCountSites')

/** 'all' | 'validated' | 'pending' */
let validationFilter = 'all'
let searchObsColumn = 'nom_espece'
let searchSitesColumn = 'nom_du_site'

const selectedObsIds = new Set()
const selectedSiteIds = new Set()

/** Filtres avancés (barre « Filtres ») : s'appliquent aux tableaux, à la carte et à l'export « vue actuelle ». */
const filters = { from: '', to: '', observateur: '', groupe: '', protocole: '', site: '' }

/** Traçabilité : vrai si la migration 20261204120000_registre_validation_tracabilite.sql a été exécutée. */
let trackingAvailable = false
const NAME_KEY = 'cen_validation_name'
let validatorName = localStorage.getItem(NAME_KEY) || ''

const INACTIVITY_LIMIT_MS = 30 * 60 * 1000
const ACTIVITY_KEY = 'cen_validation_last_activity'

const TABLE_OF = { observation: 'observations', site: 'observation_sites' }

const PROTOCOLE_OPTIONS = ['Données opportunistes', 'POPReptile', 'POPAmphibien', 'IPA']
const GROUPE_OPTIONS = ['Amphibiens', 'Reptiles', 'Oiseaux', 'Lépidoptères', 'Arachnides', 'Odonates', 'Orthoptères', 'Mammifères', 'Poissons', 'Plantes']
const STADE_OPTIONS = ['Adulte', 'Sub-Adulte', 'Juvénile', 'Imago', 'Larve', 'Ponte']
const SEXE_OPTIONS = ['Male', 'Femelle', 'Indéterminé']

/** Espèces de Corse proposées en premier (mêmes listes que l'app). */
const CORSE_SPECIES = {
  Amphibiens: [
    'Discoglosse sarde - Discoglossus sardus',
    'Discoglosse corse - Discoglossus montalentii',
    'Crapaud vert des Baléares - Bufotes viridis balearicus',
    'Grenouille de Berger - Pelophylax lessonae bergeri',
    'Rainette sarde - Hyla sarda',
    'Euprocte de Corse - Euproctus montanus',
    'Salamandre corse - Salamandra corsica'
  ],
  Reptiles: [
    'Lézard tyrrhénien - Podarcis tiliguerta',
    'Lézard sicilien - Podarcis siculus',
    'Lézard de Bedriaga - Archaeolacerta bedriagae',
    'Algyroïde de Fitzinger - Algyroides fitzingeri',
    'Couleuvre helvétique de Corse - Natrix helvetica corsa',
    'Couleuvre verte et jaune - Hierophis viridiflavus',
    'Tarente de maurétanie - Tarentola mauritanica',
    'Phyllodactyle d\'Europe - Euleptes europaea',
    'Hémydactyle verruqueux - Hemidactylus turcicus',
    'Tortue d\'Hermann - Testudo hermanni',
    'Tortue de Floride - Trachemys scripta scripta',
    'Cistude d\'Europe - Emys orbicularis'
  ]
}

function applyValidationFilter(list) {
  if (validationFilter === 'validated') return list.filter((r) => r.validated)
  if (validationFilter === 'pending') return list.filter((r) => !r.validated)
  return list
}

function dayOf(value) {
  const s = String(value ?? '')
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : ''
}

function passesDate(record) {
  if (!filters.from && !filters.to) return true
  const d = dayOf(record.date) || dayOf(record.created_at)
  if (!d) return false
  if (filters.from && d < filters.from) return false
  if (filters.to && d > filters.to) return false
  return true
}

function applyAdvancedFilters(list, kind) {
  return list.filter((r) => {
    if (!passesDate(r)) return false
    if (filters.protocole && (r.protocole || '') !== filters.protocole) return false
    if (kind === 'observation') {
      if (filters.observateur && (r.observateur || '') !== filters.observateur) return false
      if (filters.groupe && (r.groupe || '') !== filters.groupe) return false
      if (filters.site && (r.site || '') !== filters.site) return false
    } else {
      // Les sites n'ont ni observateur ni groupe : ces deux filtres ne les concernent pas.
      if (filters.site && (r.nom_du_site || '') !== filters.site) return false
    }
    return true
  })
}

function activeFilterCount() {
  return Object.values(filters).filter(Boolean).length
}

function getFilteredObservations() {
  let list = applyAdvancedFilters(applyValidationFilter(observations), 'observation')
  const q = filterObsText.trim().toLowerCase()
  if (q) {
    const key = searchObsColumn
    list = list.filter(o => {
      const val = o[key]
      if (val == null) return false
      return String(val).toLowerCase().includes(q)
    })
  }
  return list
}

function getFilteredSites() {
  let list = applyAdvancedFilters(applyValidationFilter(sites), 'site')
  const q = filterSitesText.trim().toLowerCase()
  if (q) {
    const key = searchSitesColumn
    list = list.filter(s => {
      const val = s[key]
      if (val == null) return false
      return String(val).toLowerCase().includes(q)
    })
  }
  return list
}

/** Toast ; avec { actionLabel, onAction } il affiche un bouton (ex. « Annuler ») et reste plus longtemps. */
function showToast(message, type = 'success', { actionLabel, onAction } = {}) {
  const stack = document.getElementById('toastStack')
  if (!stack) return
  const el = document.createElement('div')
  el.className = `toast ${type}`
  const text = document.createElement('span')
  text.textContent = message
  el.appendChild(text)
  const dismiss = () => {
    el.classList.add('out')
    setTimeout(() => el.remove(), 260)
  }
  if (actionLabel && onAction) {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'toast-action'
    btn.textContent = actionLabel
    btn.addEventListener('click', () => { dismiss(); onAction() })
    el.appendChild(btn)
  }
  stack.appendChild(el)
  setTimeout(dismiss, type === 'error' ? 6500 : (actionLabel ? 9000 : 2200))
}

function rerenderAll() {
  renderObservationsTable()
  renderSitesTable()
  updateMap()
  updateTabCounts()
  updateSearchSuggestions()
  updateStats()
}

function recordsOf(type) {
  return type === 'observation' ? observations : sites
}

function findRecord(type, id) {
  return recordsOf(type).find((r) => String(r.id) === String(id))
}

/* ------------------------------------------------------------------ */
/* Nom du validateur (compte partagé : on demande le nom une fois)     */
/* ------------------------------------------------------------------ */

let nameResolver = null

function renderValidatorBadge() {
  const el = document.getElementById('validatorBadge')
  if (!el) return
  el.textContent = validatorName ? `Validateur : ${validatorName}` : 'Indiquer mon nom'
  el.title = 'Changer le nom inscrit dans l’historique'
}

function askValidatorName({ force = false } = {}) {
  if (validatorName && !force) return Promise.resolve(validatorName)
  const modal = document.getElementById('nameModal')
  const input = document.getElementById('nameInput')
  if (!modal || !input) return Promise.resolve(validatorName || null)
  input.value = validatorName
  modal.classList.remove('hidden')
  setTimeout(() => input.focus(), 30)
  return new Promise((resolve) => { nameResolver = resolve })
}

function closeNameModal(value) {
  document.getElementById('nameModal')?.classList.add('hidden')
  if (nameResolver) {
    const r = nameResolver
    nameResolver = null
    r(value)
  }
}

document.getElementById('nameForm')?.addEventListener('submit', (e) => {
  e.preventDefault()
  const value = document.getElementById('nameInput').value.trim().replace(/\s+/g, ' ')
  if (!value) return
  validatorName = value
  localStorage.setItem(NAME_KEY, value)
  renderValidatorBadge()
  closeNameModal(value)
})
document.getElementById('nameModalCancel')?.addEventListener('click', () => closeNameModal(null))

/* ------------------------------------------------------------------ */
/* Journal (traçabilité)                                               */
/* ------------------------------------------------------------------ */

async function detectTracking() {
  const { error } = await supabase.from('validation_journal').select('id').limit(1)
  trackingAvailable = !error
  if (error) console.warn('Journal indisponible (migration de traçabilité non exécutée ?) :', error.message)
}

async function writeJournal(type, ids, action, changesById = null) {
  if (!trackingAvailable || !ids.length) return
  const rows = ids.map((id) => ({
    table_name: TABLE_OF[type],
    record_id: String(id),
    action,
    author: validatorName || null,
    changes: changesById ? (changesById[id] ?? null) : null
  }))
  const { error } = await supabase.from('validation_journal').insert(rows)
  if (error) console.error('Journal :', error)
}

function setLoading(on) {
  const overlay = document.getElementById('loadingOverlay')
  if (!overlay) return
  overlay.classList.toggle('hidden', !on)
}

function updateStats() {
  const set = (id, value) => {
    const el = document.getElementById(id)
    if (el) el.textContent = String(value)
  }
  set('statObsPending', observations.filter((o) => !o.validated).length)
  set('statObsOk', observations.filter((o) => o.validated).length)
  set('statSitesPending', sites.filter((s) => !s.validated).length)
  set('statSitesOk', sites.filter((s) => s.validated).length)
  syncViewState()
}

function validatedCell(isValidated) {
  return isValidated
    ? '<td class="cell-validated"><span class="status-pill yes">Validée</span></td>'
    : '<td class="cell-validated"><span class="status-pill no">À valider</span></td>'
}

function setEmptyState(kind, isEmpty) {
  const empty = document.getElementById(kind === 'observation' ? 'emptyObs' : 'emptySites')
  const tableWrap = empty?.previousElementSibling
  if (empty) empty.classList.toggle('hidden', !isEmpty)
  if (tableWrap) tableWrap.classList.toggle('hidden', isEmpty)
}

/**
 * Accès réservé aux comptes Supabase dont profiles.role vaut admin ou super_admin.
 * La vraie protection est côté base (politiques RLS, voir
 * supabase/migrations/20261129120000_securite_rls_admin_et_suppression_compte.sql) :
 * ce contrôle sert seulement à afficher un message clair.
 */
async function getAdminSession() {
  const { data } = await supabase.auth.getSession()
  const session = data?.session
  if (!session) return { ok: false, reason: '' }
  const { data: profile, error } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', session.user.id)
    .maybeSingle()
  if (error) return { ok: false, reason: 'Impossible de vérifier vos droits : ' + error.message }
  if (!profile || !['admin', 'super_admin'].includes(profile.role)) {
    return { ok: false, reason: 'Ce compte n’a pas les droits administrateur.' }
  }
  return { ok: true, reason: '' }
}

async function revokeAccess() {
  await supabase.auth.signOut()
}

function showError(el, msg) {
  if (!el) return
  el.textContent = msg || ''
  el.classList.toggle('error', !!msg)
}

function showDataHint(msg) {
  const el = document.getElementById('dataHint')
  if (!el) return
  if (!msg) {
    el.classList.add('hidden')
    el.textContent = ''
    return
  }
  el.textContent = msg
  el.classList.remove('hidden')
}

function showLoginWarning() {}

function checkEnvironment() {}

function formatDate(iso) {
  if (!iso) return '—'
  try {
    return new Date(iso).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })
  } catch {
    return String(iso)
  }
}

/** Format nom d'espèce : première lettre en majuscule, reste en minuscules, italique à l'affichage. */
function formatSpecies(str) {
  if (str == null || String(str).trim() === '') return '—'
  const t = String(str).trim().toLowerCase()
  return t.charAt(0).toUpperCase() + t.slice(1)
}

function speciesHtml(str) {
  if (str == null || String(str).trim() === '') return '—'
  const raw = String(str).trim()
  const parts = raw.split(/\s[-–—]\s/)
  if (parts.length >= 2) {
    const common = parts[0]
    const latin = parts.slice(1).join(' – ')
    const author = latin.match(/^(.*?)(\s*\([^)]*\))\s*$/)
    if (author) return `${escapeHtml(common)} — <em>${escapeHtml(author[1].trim())}</em>${escapeHtml(author[2])}`
    return `${escapeHtml(common)} — <em>${escapeHtml(latin)}</em>`
  }
  return `<em>${escapeHtml(raw)}</em>`
}

function escapeHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function formatFieldDate(value) {
  if (value == null || String(value).trim() === '') return '—'
  const s = String(value)
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
    const d = new Date(s.slice(0, 10) + 'T12:00:00')
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })
    }
  }
  return s
}

function toLatLng(lat, lng) {
  const la = typeof lat === 'number' ? lat : parseFloat(String(lat ?? '').replace(',', '.'))
  const ln = typeof lng === 'number' ? lng : parseFloat(String(lng ?? '').replace(',', '.'))
  if (!Number.isFinite(la) || !Number.isFinite(ln)) return null
  if (Math.abs(la) > 90 || Math.abs(ln) > 180) return null
  if (la === 0 && ln === 0) return null
  return [la, ln]
}

function parsePath(raw) {
  let path = raw
  if (path == null || path === '') return []
  if (typeof path === 'string') {
    try { path = JSON.parse(path) } catch { return [] }
  }
  if (path && path.type === 'LineString' && Array.isArray(path.coordinates)) {
    return path.coordinates.map((c) => Array.isArray(c) ? toLatLng(c[1], c[0]) : null).filter(Boolean)
  }
  if (!Array.isArray(path)) return []
  return path.map((p) => {
    if (Array.isArray(p)) return toLatLng(p[0], p[1])
    if (p && typeof p === 'object') return toLatLng(p.lat ?? p.latitude, p.lng ?? p.lon ?? p.longitude)
    return null
  }).filter(Boolean)
}

function sitePosition(site) {
  const path = parsePath(site && site.path_coordinates)
  if (path.length >= 2) return { latlng: path[Math.floor(path.length / 2)], path, linear: true }
  const point = toLatLng(site && site.latitude, site && site.longitude)
  if (point) return { latlng: point, path: [], linear: false }
  if (path.length === 1) return { latlng: path[0], path, linear: false }
  return null
}

function resolveObservationPosition(obs) {
  const direct = toLatLng(obs && obs.latitude, obs && obs.longitude)
  if (direct) return { latlng: direct, inferred: false }
  const name = String(obs && obs.site ? obs.site : '').trim().toLowerCase()
  if (!name) return null
  const site = sites.find((s) => String(s.nom_du_site || '').trim().toLowerCase() === name)
  const pos = site ? sitePosition(site) : null
  if (!pos) return null
  return { latlng: pos.latlng, inferred: true }
}

function popupStatus(validated) {
  return validated
    ? '<div class="popup-line"><strong>Statut :</strong> validée</div>'
    : '<div class="popup-line"><strong>Statut :</strong> à valider</div>'
}

function escapeCsvCell(val) {
  if (val == null) return ''
  const s = String(val)
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`
  return s
}

function downloadCsv(filename, content) {
  const blob = new Blob(['\uFEFF' + content], { type: 'text/csv;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = filename
  a.click()
  URL.revokeObjectURL(a.href)
}

function showApp() {
  loginSection.classList.add('hidden')
  dataSection.classList.remove('hidden')
  headerActions.innerHTML =
    '<button type="button" class="btn btn-outline btn-sm validator-badge" id="validatorBadge"></button>' +
    '<button type="button" class="btn btn-ghost btn-sm" id="btnLogoutHeader">Fermer la session</button>'
  document.getElementById('btnLogoutHeader').addEventListener('click', () => logout())
  document.getElementById('validatorBadge').addEventListener('click', () => askValidatorName({ force: true }))
  renderValidatorBadge()
  markActivity({ force: true })
  loadData()
}

function hideApp(message = '') {
  loginSection.classList.remove('hidden')
  dataSection.classList.add('hidden')
  headerActions.innerHTML = ''
  if (loginPasswordInput) loginPasswordInput.value = ''
  showError(loginError, message)
}

async function logout(message = '') {
  closeSheet({ force: true })
  await revokeAccess()
  localStorage.removeItem(ACTIVITY_KEY)
  hideApp(message)
}

/* ------------------------------------------------------------------ */
/* Déconnexion après 30 min d'inactivité                               */
/* ------------------------------------------------------------------ */

let lastActivityWrite = 0
function markActivity({ force = false } = {}) {
  const now = Date.now()
  if (!force && now - lastActivityWrite < 15000) return
  lastActivityWrite = now
  localStorage.setItem(ACTIVITY_KEY, String(now))
}

function inactiveTooLong() {
  const last = Number(localStorage.getItem(ACTIVITY_KEY) || 0)
  return last > 0 && Date.now() - last > INACTIVITY_LIMIT_MS
}

;['pointerdown', 'keydown', 'wheel', 'touchstart', 'mousemove'].forEach((evt) => {
  window.addEventListener(evt, () => {
    if (!dataSection.classList.contains('hidden')) markActivity()
  }, { passive: true })
})

setInterval(() => {
  if (dataSection.classList.contains('hidden')) return
  if (inactiveTooLong()) logout('Session fermée après 30 minutes sans activité.')
}, 30000)

async function loadData() {
  showDataHint('')
  setLoading(true)
  let obsError = null
  let sitesError = null

  try {
    const { data: obsData, error: oErr } = await supabase
      .from('observations')
      .select('*')
      .order('created_at', { ascending: false })
    obsError = oErr
    if (oErr) console.error('Observations:', oErr)
    observations = obsError ? [] : (obsData || [])

    const { data: sitesData, error: sErr } = await supabase
      .from('observation_sites')
      .select('*')
      .order('created_at', { ascending: false })
    sitesError = sErr
    if (sErr) console.error('Sites:', sErr)
    sites = sitesError ? [] : (sitesData || [])
    await detectTracking()
  } finally {
    setLoading(false)
  }

  if (obsError || sitesError) {
    const errMsg = [obsError, sitesError].filter(Boolean).map(e => e?.message || e?.code || String(e)).join(' — ')
    showDataHint(
      'Impossible de charger les données. ' +
        (errMsg ? `Erreur Supabase : ${errMsg}. ` : '') +
        'Vérifiez que votre compte a le rôle admin dans la table profiles (voir README).'
    )
  } else if (observations.length === 0 && sites.length === 0) {
    showDataHint(
      'Aucune donnée visible. Si des lignes existent dans Supabase, vérifiez que votre compte a le rôle admin dans la table profiles (voir README).'
    )
  } else if (!trackingAvailable) {
    showDataHint(
      'Historique désactivé : exécutez une fois supabase/migrations/20261204120000_registre_validation_tracabilite.sql dans le SQL Editor de Supabase pour enregistrer qui valide et qui modifie.'
    )
  }

  populateFilterOptions()
  renderObservationsTable()
  renderSitesTable()
  updateMap()
  updateTabCounts()
  updateStats()
  updateSearchSuggestions()
}

function updateTabCounts() {
  const totalObs = observations.length
  const totalSites = sites.length
  const obsList = getFilteredObservations()
  const siteList = getFilteredSites()
  const selObs = obsList.filter(o => selectedObsIds.has(o.id)).length
  const selSites = siteList.filter(s => selectedSiteIds.has(s.id)).length
  if (tabCountObs) {
    if (selObs > 0) {
      tabCountObs.textContent = `${obsList.length} · ${selObs}`
      tabCountObs.title = `${totalObs} au total, ${obsList.length} filtrées, ${selObs} sélectionnée(s)`
    } else if (obsList.length !== totalObs) {
      tabCountObs.textContent = `${obsList.length}/${totalObs}`
      tabCountObs.title = `${obsList.length} filtrées sur ${totalObs}`
    } else {
      tabCountObs.textContent = String(totalObs)
      tabCountObs.title = ''
    }
  }
  if (tabCountSites) {
    if (selSites > 0) {
      tabCountSites.textContent = `${siteList.length} · ${selSites}`
      tabCountSites.title = `${totalSites} au total, ${siteList.length} filtrés, ${selSites} sélectionné(s)`
    } else if (siteList.length !== totalSites) {
      tabCountSites.textContent = `${siteList.length}/${totalSites}`
      tabCountSites.title = `${siteList.length} filtrés sur ${totalSites}`
    } else {
      tabCountSites.textContent = String(totalSites)
      tabCountSites.title = ''
    }
  }
  const obsMeta = document.getElementById('obsResultMeta')
  if (obsMeta) {
    obsMeta.textContent = obsList.length === totalObs
      ? `${totalObs} observation${totalObs > 1 ? 's' : ''}`
      : `${obsList.length} sur ${totalObs} observations`
  }
  const sitesMeta = document.getElementById('sitesResultMeta')
  if (sitesMeta) {
    sitesMeta.textContent = siteList.length === totalSites
      ? `${totalSites} site${totalSites > 1 ? 's' : ''}`
      : `${siteList.length} sur ${totalSites} sites`
  }
  const obsSel = document.getElementById('obsSelectionLabel')
  const obsBar = document.querySelector('.selection-toolbar[data-type="observation"]')
  if (obsSel) obsSel.textContent = selObs > 0
    ? `${selObs} observation${selObs > 1 ? 's' : ''} cochée${selObs > 1 ? 's' : ''}`
    : 'Cochez des lignes pour les valider ou supprimer en lot, ou les surligner sur la carte.'
  if (obsBar) obsBar.classList.toggle('has-selection', selObs > 0)
  const sitesSel = document.getElementById('sitesSelectionLabel')
  const sitesBar = document.querySelector('.selection-toolbar[data-type="site"]')
  if (sitesSel) sitesSel.textContent = selSites > 0
    ? `${selSites} site${selSites > 1 ? 's' : ''} coché${selSites > 1 ? 's' : ''}`
    : 'Cochez des lignes pour les valider ou supprimer en lot, ou les surligner sur la carte.'
  if (sitesBar) sitesBar.classList.toggle('has-selection', selSites > 0)
  updateMapVisibleCount()
}

function countMapped(list, kind) {
  let placed = 0
  list.forEach((row) => {
    if (kind === 'observation' ? resolveObservationPosition(row) : sitePosition(row)) placed += 1
  })
  return { placed, missing: list.length - placed }
}

function updateMapVisibleCount() {
  const el = document.getElementById('mapVisibleCount')
  const empty = document.getElementById('mapEmpty')
  if (!el) return
  const showObs = document.getElementById('mapShowObs')?.checked !== false
  const showSites = document.getElementById('mapShowSites')?.checked !== false
  const { obs, siteList } = getMapVisibleObsAndSites()
  const obsCount = showObs ? countMapped(obs, 'observation') : { placed: 0, missing: 0 }
  const siteCount = showSites ? countMapped(siteList, 'site') : { placed: 0, missing: 0 }
  const missing = obsCount.missing + siteCount.missing
  el.textContent = `${obsCount.placed} observation${obsCount.placed > 1 ? 's' : ''} · ${siteCount.placed} site${siteCount.placed > 1 ? 's' : ''} sur la carte${missing ? ` · ${missing} sans position` : ''}`
  if (empty) empty.classList.toggle('hidden', obsCount.placed + siteCount.placed > 0)
}

function getPhotoUrls(record) {
  const raw = record && record.photo_url
  if (!raw) return []
  const s = String(raw).trim()
  if (s.startsWith('[')) {
    try {
      const arr = JSON.parse(s)
      return Array.isArray(arr) ? arr.filter(u => typeof u === 'string') : [s]
    } catch {
      return [s]
    }
  }
  return [s]
}

function serializePhotoUrls(urls) {
  const list = urls.filter(Boolean).slice(0, 3)
  return list.length > 0 ? JSON.stringify(list) : null
}

/** Appelé quand une image photo ne charge pas (ex. supprimée du bucket). Met à jour Supabase et la donnée locale puis réaffiche. */
async function handlePhotoLoadError(id, type, failedUrl) {
  const record = type === 'observation' ? observations.find(x => x.id === id) : sites.find(x => x.id === id)
  if (!record) return
  const urls = getPhotoUrls(record).filter(u => u !== failedUrl)
  const photo_url = serializePhotoUrls(urls)
  const table = type === 'observation' ? 'observations' : 'observation_sites'
  const { error } = await supabase.from(table).update({ photo_url }).eq('id', id)
  if (error) {
    console.error('Mise à jour photo_url après erreur chargement:', error)
    return
  }
  record.photo_url = photo_url
  renderObservationsTable()
  renderSitesTable()
  updateMap()
  updateTabCounts()
}

function openLightbox(urls, index = 0) {
  if (!urls.length) return
  const el = document.getElementById('lightbox')
  const img = document.getElementById('lightboxImg')
  const counter = document.getElementById('lightboxCounter')
  if (!el || !img) return
  window._lightboxUrls = urls
  window._lightboxIndex = index
  img.src = urls[index]
  counter.textContent = urls.length > 1 ? (index + 1) + ' / ' + urls.length : ''
  el.classList.remove('hidden')
  document.body.style.overflow = 'hidden'
}

function closeLightbox() {
  const el = document.getElementById('lightbox')
  if (!el) return
  el.classList.add('hidden')
  document.body.style.overflow = ''
}

function lightboxPrev() {
  if (!window._lightboxUrls || window._lightboxUrls.length <= 1) return
  window._lightboxIndex = (window._lightboxIndex - 1 + window._lightboxUrls.length) % window._lightboxUrls.length
  document.getElementById('lightboxImg').src = window._lightboxUrls[window._lightboxIndex]
  document.getElementById('lightboxCounter').textContent = (window._lightboxIndex + 1) + ' / ' + window._lightboxUrls.length
}

function lightboxNext() {
  if (!window._lightboxUrls || window._lightboxUrls.length <= 1) return
  window._lightboxIndex = (window._lightboxIndex + 1) % window._lightboxUrls.length
  document.getElementById('lightboxImg').src = window._lightboxUrls[window._lightboxIndex]
  document.getElementById('lightboxCounter').textContent = (window._lightboxIndex + 1) + ' / ' + window._lightboxUrls.length
}

function rowActions(record, type) {
  const id = escapeHtml(record.id)
  const open = `<button type="button" class="btn btn-sm btn-outline btn-open" data-id="${id}" data-type="${type}" title="Voir et modifier la fiche">Fiche</button>`
  const locate = `<button type="button" class="btn btn-sm btn-ghost btn-locate" data-id="${id}" data-type="${type}" title="Voir sur la carte">Carte</button>`
  const validate = record.validated
    ? `<button type="button" class="btn btn-sm btn-ghost btn-unvalidate" data-id="${id}" data-type="${type}" title="Retirer la validation">Retirer</button>`
    : `<button type="button" class="btn btn-sm btn-validate" data-id="${id}" data-type="${type}">Valider</button>`
  return `<td class="cell-actions"><div class="row-actions">${open}${validate}${locate}</div></td>`
}

function validatedAtCell(record) {
  if (!record.validated_at) return '<td class="cell-date">—</td>'
  const by = record.validated_by ? `<span class="cell-by">par ${escapeHtml(record.validated_by)}</span>` : ''
  return `<td class="cell-date">${formatDate(record.validated_at)}${by}</td>`
}

function photoCell(record, type) {
  const urls = getPhotoUrls(record)
  if (!urls.length) return `<td class="cell-photo"><span class="no-photo">—</span></td>`
  return `<td class="cell-photo"><button type="button" class="cell-photo-btn" data-id="${escapeHtml(record.id)}" data-type="${type}" title="Agrandir">${urls.map((u, i) => `<img src="${escapeHtml(u)}" alt="" loading="lazy" data-index="${i}" />`).join('')}</button></td>`
}

function textCell(val) {
  return `<td>${val != null && val !== '' ? escapeHtml(val) : '—'}</td>`
}

/** Colonnes marquées opt: true sont masquées sur téléphone (la fiche les montre toutes). */
const OBS_COLUMNS = [
  { key: '_select', type: 'select' },
  { key: '_action', label: 'Action', type: 'action', thClass: 'col-actions' },
  { key: 'validated', label: 'Statut', type: 'validated', thClass: 'col-status' },
  { key: 'nom_espece', label: 'Espèce' },
  { key: 'date', label: 'Date' },
  { key: 'site', label: 'Site', opt: true },
  { key: 'protocole', label: 'Protocole', opt: true },
  { key: 'effectif', label: 'Effectif', opt: true },
  { key: 'groupe', label: 'Groupe', opt: true },
  { key: 'stade', label: 'Stade', opt: true },
  { key: 'sexe', label: 'Sexe', opt: true },
  { key: 'observateur', label: 'Observateur', opt: true },
  { key: 'passage', label: 'Passage', opt: true },
  { key: 'presence', label: 'Présence', type: 'bool', opt: true },
  { key: 'photo_url', label: 'Photo', type: 'photo', opt: true },
  { key: 'remarques', label: 'Remarques', opt: true },
  { key: 'latitude', label: 'Lat', type: 'num', opt: true },
  { key: 'longitude', label: 'Lon', type: 'num', opt: true },
  { key: 'created_at', label: 'Saisie', type: 'date', opt: true },
  { key: 'validated_at', label: 'Validé', type: 'validatedAt', opt: true }
]

const SITE_COLUMNS = [
  { key: '_select', type: 'select' },
  { key: '_action', label: 'Action', type: 'action', thClass: 'col-actions' },
  { key: 'validated', label: 'Statut', type: 'validated', thClass: 'col-status' },
  { key: 'nom_du_site', label: 'Nom du site' },
  { key: 'date', label: 'Date' },
  { key: 'protocole', label: 'Protocole', opt: true },
  { key: 'latitude', label: 'Lat', type: 'num', opt: true },
  { key: 'longitude', label: 'Lon', type: 'num', opt: true },
  { key: 'length_meters', label: 'Longueur (m)', type: 'num', opt: true },
  { key: 'photo_url', label: 'Photo', type: 'photo', opt: true },
  { key: 'created_at', label: 'Saisie', type: 'date', opt: true },
  { key: 'validated_at', label: 'Validé', type: 'validatedAt', opt: true }
]

function cellHtml(c, r, type, selectedSet) {
  const id = escapeHtml(r.id)
  switch (c.type) {
    case 'select':
      return `<td class="cell-select"><input type="checkbox" class="row-select" data-id="${id}" data-type="${type}" ${selectedSet.has(r.id) ? 'checked' : ''} aria-label="Sélectionner"></td>`
    case 'action': return rowActions(r, type)
    case 'validated': return validatedCell(!!r.validated)
    case 'validatedAt': return validatedAtCell(r)
    case 'photo': return photoCell(r, type)
    case 'bool': return `<td>${r[c.key] ? 'Oui' : 'Non'}</td>`
    case 'num': return `<td class="cell-numeric">${r[c.key] != null && r[c.key] !== '' ? Number(r[c.key]).toFixed(c.key === 'length_meters' ? 1 : 5) : '—'}</td>`
    case 'date': return `<td class="cell-date">${formatDate(r[c.key])}</td>`
  }
  const val = r[c.key]
  if (c.key === 'nom_espece') return `<td class="cell-species" title="${escapeHtml(val ?? '')}">${speciesHtml(val)}</td>`
  if (c.key === 'date') return `<td class="cell-date">${escapeHtml(formatFieldDate(val))}</td>`
  if (c.key === 'remarques') {
    const text = val != null && String(val).trim() !== '' ? escapeHtml(val) : '—'
    return `<td class="cell-notes" title="${val != null ? escapeHtml(val) : ''}">${text}</td>`
  }
  return textCell(val)
}

function renderTable(type) {
  const isObs = type === 'observation'
  const filtered = isObs ? getFilteredObservations() : getFilteredSites()
  const columns = isObs ? OBS_COLUMNS : SITE_COLUMNS
  const selectedSet = isObs ? selectedObsIds : selectedSiteIds
  const thead = isObs ? theadObservations : theadSites
  const tbody = isObs ? tbodyObservations : tbodySites
  setEmptyState(type, filtered.length === 0)
  const opt = (c) => (c.opt ? ' data-opt="1"' : '')
  thead.innerHTML = '<tr>' + columns.map((c) => c.type === 'select'
    ? '<th class="cell-select"></th>'
    : `<th class="${c.thClass || ''}"${opt(c)}>${c.label}</th>`).join('') + '</tr>'
  tbody.innerHTML = filtered.map((r) => {
    const cells = columns.map((c) => {
      const html = cellHtml(c, r, type, selectedSet)
      return c.opt ? html.replace('<td', '<td data-opt="1"') : html
    })
    const cls = [selectedSet.has(r.id) ? 'selected' : '', r.validated ? '' : 'is-pending'].join(' ').trim()
    return `<tr data-id="${escapeHtml(r.id)}" data-type="${type}" class="${cls}">${cells.join('')}</tr>`
  }).join('')
}

function renderObservationsTable() { renderTable('observation') }
function renderSitesTable() { renderTable('site') }

/** Un seul écouteur par tableau (délégation) au lieu d'un par bouton. */
function bindTableEvents(tbody, type) {
  tbody.addEventListener('change', (e) => {
    const cb = e.target.closest('.row-select')
    if (!cb) return
    const set = type === 'observation' ? selectedObsIds : selectedSiteIds
    const record = findRecord(type, cb.dataset.id)
    if (!record) return
    if (cb.checked) set.add(record.id); else set.delete(record.id)
    cb.closest('tr').classList.toggle('selected', cb.checked)
    updateMap()
    updateTabCounts()
    reframeAfterSelection()
  })
  tbody.addEventListener('click', (e) => {
    const btn = e.target.closest('button')
    if (btn) {
      const id = btn.dataset.id
      if (btn.classList.contains('btn-open')) openSheet(type, id)
      else if (btn.classList.contains('btn-locate')) focusRecord(type, id)
      else if (btn.classList.contains('btn-validate')) setValidated(type, [id], true)
      else if (btn.classList.contains('btn-unvalidate')) setValidated(type, [id], false)
      else if (btn.classList.contains('cell-photo-btn')) {
        const record = findRecord(type, id)
        const urls = record ? getPhotoUrls(record) : []
        const img = e.target.closest('img')
        const index = img ? parseInt(img.dataset.index, 10) : 0
        if (urls.length) openLightbox(urls, isNaN(index) ? 0 : index)
      }
      return
    }
    if (e.target.closest('input, a, label')) return
    // Clic ailleurs sur la ligne : montre la donnée sur la carte (ou ouvre la fiche si pas de carte à côté).
    const tr = e.target.closest('tr[data-id]')
    if (!tr) return
    if (rowClickShowsMap()) focusRecord(type, tr.dataset.id)
    else openSheet(type, tr.dataset.id)
  })
  tbody.addEventListener('dblclick', (e) => {
    if (e.target.closest('button, input, a, label')) return
    const tr = e.target.closest('tr[data-id]')
    if (tr) openSheet(type, tr.dataset.id)
  })
  tbody.addEventListener('error', (e) => {
    const img = e.target
    if (!(img instanceof HTMLImageElement)) return
    const btn = img.closest('.cell-photo-btn')
    if (btn && btn.dataset.id) handlePhotoLoadError(findRecord(type, btn.dataset.id)?.id, type, img.getAttribute('src'))
  }, true)
}

/**
 * Valide ou retire la validation de plusieurs lignes d'un coup.
 * Propose « Annuler » dans le toast : remet chaque ligne dans son état précédent.
 */
async function setValidated(type, ids, validated, { undo = true } = {}) {
  const targets = ids.map((id) => findRecord(type, id)).filter((r) => r && !!r.validated !== validated)
  if (!targets.length) {
    showToast(validated ? 'Déjà validé.' : 'Rien à retirer.', 'error')
    return
  }
  if (validated && trackingAvailable && !(await askValidatorName())) return
  const now = new Date().toISOString()
  const payload = validated
    ? { validated: true, validated_at: now }
    : { validated: false, validated_at: null }
  if (trackingAvailable) payload.validated_by = validated ? validatorName : null
  const before = targets.map((r) => ({ id: r.id, validated: !!r.validated, validated_at: r.validated_at ?? null, validated_by: r.validated_by ?? null }))
  const idList = targets.map((r) => r.id)
  const { data, error } = await supabase.from(TABLE_OF[type]).update(payload).in('id', idList).select('id')
  if (error || !data || data.length === 0) {
    console.error('Validation:', error)
    showToast(validated ? 'Échec de la validation.' : 'Échec du retrait.', 'error')
    return
  }
  const done = new Set(data.map((d) => String(d.id)))
  targets.forEach((r) => { if (done.has(String(r.id))) Object.assign(r, payload) })
  writeJournal(type, idList.filter((id) => done.has(String(id))), validated ? 'validation' : 'retrait')
  rerenderAll()
  refreshSheetIfOpen()
  const n = done.size
  const noun = type === 'observation' ? `observation${n > 1 ? 's' : ''}` : `site${n > 1 ? 's' : ''}`
  const verb = validated
    ? (type === 'observation' ? `validée${n > 1 ? 's' : ''}` : `validé${n > 1 ? 's' : ''}`)
    : `retirée${n > 1 ? 's' : ''} de la validation`
  const message = `${n} ${noun} ${verb}`
  if (!undo) { showToast(message); return }
  showToast(message, 'success', { actionLabel: 'Annuler', onAction: () => restoreValidation(type, before) })
  idList.forEach((id) => {
    const row = (type === 'observation' ? tbodyObservations : tbodySites)?.querySelector(`tr[data-id="${CSS.escape(String(id))}"]`)
    if (row) {
      row.classList.add('row-flash')
      setTimeout(() => row.classList.remove('row-flash'), 700)
    }
  })
}

/** Remet l'état de validation précédent (regroupe les lignes qui avaient le même état). */
async function restoreValidation(type, before) {
  const groups = new Map()
  before.forEach((b) => {
    const state = { validated: b.validated, validated_at: b.validated_at }
    if (trackingAvailable) state.validated_by = b.validated_by
    const key = JSON.stringify(state)
    if (!groups.has(key)) groups.set(key, { state, ids: [] })
    groups.get(key).ids.push(b.id)
  })
  for (const { state, ids } of groups.values()) {
    const { error } = await supabase.from(TABLE_OF[type]).update(state).in('id', ids)
    if (error) {
      console.error('Annulation:', error)
      showToast('Impossible d’annuler.', 'error')
      return
    }
    ids.forEach((id) => { const r = findRecord(type, id); if (r) Object.assign(r, state) })
    writeJournal(type, ids, state.validated ? 'validation' : 'retrait')
  }
  rerenderAll()
  refreshSheetIfOpen()
  showToast('Action annulée')
}

function validateSelection(type, validated) {
  const set = type === 'observation' ? selectedObsIds : selectedSiteIds
  const visible = type === 'observation' ? getFilteredObservations() : getFilteredSites()
  const ids = visible.filter((r) => set.has(r.id)).map((r) => r.id)
  if (!ids.length) return
  setValidated(type, ids, validated)
}

function selectAllObservation() {
  getFilteredObservations().forEach(o => { if (o.id) selectedObsIds.add(o.id) })
  renderObservationsTable()
  renderSitesTable()
  updateMap()
  updateTabCounts()
  reframeAfterSelection()
}
function deselectAllObservation() {
  selectedObsIds.clear()
  renderObservationsTable()
  renderSitesTable()
  updateMap()
  updateTabCounts()
  reframeAfterSelection()
}
function invertSelectionObservation() {
  const filtered = getFilteredObservations()
  filtered.forEach(o => {
    if (!o.id) return
    if (selectedObsIds.has(o.id)) selectedObsIds.delete(o.id)
    else selectedObsIds.add(o.id)
  })
  renderObservationsTable()
  renderSitesTable()
  updateMap()
  updateTabCounts()
  reframeAfterSelection()
}

function selectAllSite() {
  getFilteredSites().forEach(s => { if (s.id) selectedSiteIds.add(s.id) })
  renderObservationsTable()
  renderSitesTable()
  updateMap()
  updateTabCounts()
  reframeAfterSelection()
}
function deselectAllSite() {
  selectedSiteIds.clear()
  renderObservationsTable()
  renderSitesTable()
  updateMap()
  updateTabCounts()
  reframeAfterSelection()
}
function invertSelectionSite() {
  const filtered = getFilteredSites()
  filtered.forEach(s => {
    if (!s.id) return
    if (selectedSiteIds.has(s.id)) selectedSiteIds.delete(s.id)
    else selectedSiteIds.add(s.id)
  })
  renderObservationsTable()
  renderSitesTable()
  updateMap()
  updateTabCounts()
  reframeAfterSelection()
}

function markerOptions(kind, selected, pending) {
  return {
    radius: selected ? 8 : (kind === 'observation' ? 6 : 7),
    fillColor: selected ? '#b45309' : (kind === 'observation' ? '#1f6f8b' : '#1e4d3e'),
    color: pending ? '#8d5b12' : '#ffffff',
    weight: pending ? 3 : 2,
    fillOpacity: 0.92
  }
}

function observationPopup(o, inferred) {
  const species = o.nom_espece ? speciesHtml(o.nom_espece) : 'Espèce non renseignée'
  return `<div class="popup-content">
    <div class="popup-kicker">Observation</div>
    <div class="popup-title">${species}</div>
    <div class="popup-line">${escapeHtml(formatFieldDate(o.date))}${o.site ? ' · ' + escapeHtml(o.site) : ''}</div>
    <div class="popup-line">${escapeHtml(o.protocole || '—')}${o.effectif ? ' · effectif ' + escapeHtml(o.effectif) : ''}</div>
    <div class="popup-line">${escapeHtml(o.observateur || 'Observateur non renseigné')}</div>
    ${popupStatus(o.validated)}
    ${inferred ? '<div class="popup-inferred">Position reprise du site</div>' : ''}
    <button type="button" class="popup-open" data-type="observation" data-id="${escapeHtml(o.id)}">Ouvrir la fiche</button>
  </div>`
}

function sitePopup(s, linear) {
  const length = s.length_meters != null ? `${Number(s.length_meters).toFixed(0)} m` : '—'
  return `<div class="popup-content">
    <div class="popup-kicker">${linear ? 'Transect' : 'Site'}</div>
    <div class="popup-title">${escapeHtml(s.nom_du_site || 'Site sans nom')}</div>
    <div class="popup-line">${escapeHtml(formatFieldDate(s.date))}${s.protocole ? ' · ' + escapeHtml(s.protocole) : ''}</div>
    ${linear ? `<div class="popup-line">Longueur : ${escapeHtml(length)}</div>` : ''}
    ${popupStatus(s.validated)}
    <button type="button" class="popup-open" data-type="site" data-id="${escapeHtml(s.id)}">Ouvrir la fiche</button>
  </div>`
}

function collectLatLngs(obs, siteList) {
  const latLngs = []
  obs.forEach((o) => {
    const pos = resolveObservationPosition(o)
    if (pos) latLngs.push(pos.latlng)
  })
  siteList.forEach((s) => {
    const pos = sitePosition(s)
    if (!pos) return
    if (pos.path.length >= 2) pos.path.forEach((p) => latLngs.push(p))
    else latLngs.push(pos.latlng)
  })
  return latLngs
}

function fitMap(latLngs, maxZoom) {
  if (!mapInstance) return
  mapInstance.invalidateSize()
  if (!latLngs.length) {
    mapInstance.setView(CORSICA_CENTER, 8)
    return
  }
  mapInstance.fitBounds(L.latLngBounds(latLngs).pad(0.18), { maxZoom: maxZoom ?? 12 })
}

function updateMap() {
  const container = document.getElementById('map')
  if (!container || typeof L === 'undefined') return

  const showObs = document.getElementById('mapShowObs')?.checked !== false
  const showSites = document.getElementById('mapShowSites')?.checked !== false
  const { obs: filteredObs, siteList: filteredSitesList } = getMapVisibleObsAndSites()

  if (!mapInstance) {
    mapInstance = L.map('map', { scrollWheelZoom: true }).setView(CORSICA_CENTER, 8)
    L.control.scale({ imperial: false, position: 'bottomleft' }).addTo(mapInstance)
    mapBaseLayers = {
      osm: L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '&copy; OpenStreetMap' }),
      satellite: L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { attribution: '&copy; Esri' }),
      topo: L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', { attribution: '&copy; OpenTopoMap' }),
      dark: L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', { attribution: '&copy; CARTO' })
    }
    mapBaseLayers.osm.addTo(mapInstance)
    clusterGroupObs = L.markerClusterGroup({ maxClusterRadius: 42, spiderfyOnMaxZoom: true, showCoverageOnHover: false })
    clusterGroupSites = L.markerClusterGroup({
      maxClusterRadius: 48,
      spiderfyOnMaxZoom: true,
      showCoverageOnHover: false,
      iconCreateFunction: function (cluster) {
        const count = cluster.getChildCount()
        const size = count >= 20 ? 'large' : count >= 10 ? 'medium' : 'small'
        return L.divIcon({
          html: '<div><span>' + count + '</span></div>',
          className: 'marker-cluster marker-cluster-sites marker-cluster-' + size,
          iconSize: L.point(40, 40)
        })
      }
    })
    layerGroupSitesLine = L.layerGroup()
    clusterGroupObs.addTo(mapInstance)
    clusterGroupSites.addTo(mapInstance)
    layerGroupSitesLine.addTo(mapInstance)
    const sel = document.getElementById('basemapSelect')
    if (sel && !sel.dataset.bound) {
      sel.dataset.bound = '1'
      sel.addEventListener('change', (e) => {
        Object.values(mapBaseLayers).forEach((l) => mapInstance.removeLayer(l))
        const next = mapBaseLayers[e.target.value] || mapBaseLayers.osm
        next.addTo(mapInstance)
        clusterGroupObs.addTo(mapInstance)
        clusterGroupSites.addTo(mapInstance)
        layerGroupSitesLine.addTo(mapInstance)
      })
    }
    window.addEventListener('resize', () => mapInstance && mapInstance.invalidateSize())
    // Clic dans le vide : enlève la mise en évidence.
    mapInstance.on('click', () => { if (focused) clearFocus() })
    mapInstance.on('popupopen', (e) => {
      const btn = e.popup.getElement()?.querySelector('.popup-open')
      if (btn) btn.addEventListener('click', () => openSheet(btn.dataset.type, btn.dataset.id))
    })
  }

  clusterGroupObs.clearLayers()
  clusterGroupSites.clearLayers()
  layerGroupSitesLine.clearLayers()
  obsMarkerById = new Map()
  siteMarkerById = new Map()
  siteLineById = new Map()

  if (showObs) {
    filteredObs.forEach((o) => {
      const pos = resolveObservationPosition(o)
      if (!pos || !o.id) return
      const selected = selectedObsIds.has(o.id)
      const marker = L.circleMarker(pos.latlng, markerOptions('observation', selected, !o.validated))
        .bindPopup(observationPopup(o, pos.inferred))
      clusterGroupObs.addLayer(marker)
      obsMarkerById.set(String(o.id), marker)
    })
  }

  if (showSites) {
    filteredSitesList.forEach((s) => {
      const pos = sitePosition(s)
      if (!pos || !s.id) return
      const selected = selectedSiteIds.has(s.id)
      if (pos.linear && pos.path.length >= 2) {
        const line = L.polyline(pos.path, {
          color: selected ? '#b45309' : '#9a6700',
          weight: selected ? 6 : 4,
          opacity: 0.9
        }).bindPopup(sitePopup(s, true))
        layerGroupSitesLine.addLayer(line)
        siteLineById.set(String(s.id), line)
      }
      const marker = L.circleMarker(pos.latlng, markerOptions('site', selected, !s.validated))
        .bindPopup(sitePopup(s, pos.linear))
      clusterGroupSites.addLayer(marker)
      siteMarkerById.set(String(s.id), marker)
    })
  }

  drawFocusHighlight()
  updateMapVisibleCount()
  if (!mapFittedOnce) {
    const pts = collectLatLngs(showObs ? filteredObs : [], showSites ? filteredSitesList : [])
    if (pts.length) {
      mapFittedOnce = true
      setTimeout(() => fitMap(pts, 11), 80)
    }
  }
  requestAnimationFrame(() => mapInstance && mapInstance.invalidateSize())
}

/** Lignes cochées visibles dans le tableau ; s'il y en a, la carte n'affiche qu'elles. */
function hasMapSelection() {
  return getFilteredObservations().some((o) => selectedObsIds.has(o.id)) ||
    getFilteredSites().some((s) => selectedSiteIds.has(s.id))
}

function getMapVisibleObsAndSites() {
  const obs = getFilteredObservations()
  const siteList = getFilteredSites()
  if (!hasMapSelection()) return { obs, siteList }
  return {
    obs: obs.filter((o) => selectedObsIds.has(o.id)),
    siteList: siteList.filter((s) => selectedSiteIds.has(s.id))
  }
}

/** Après un changement de cases cochées : la carte se recadre sur la sélection, ou sur tout. */
function reframeAfterSelection() {
  if (!mapInstance) return
  const showObs = document.getElementById('mapShowObs')?.checked !== false
  const showSites = document.getElementById('mapShowSites')?.checked !== false
  const { obs, siteList } = getMapVisibleObsAndSites()
  const pts = collectLatLngs(showObs ? obs : [], showSites ? siteList : [])
  if (pts.length) fitMap(pts, hasMapSelection() ? 15 : 11)
}

function frameTargets() {
  const showObs = document.getElementById('mapShowObs')?.checked !== false
  const showSites = document.getElementById('mapShowSites')?.checked !== false
  const { obs, siteList } = getMapVisibleObsAndSites()
  return { obs: showObs ? obs : [], siteList: showSites ? siteList : [] }
}

function zoomMapToSelection() {
  if (!mapInstance) updateMap()
  const { obs, siteList } = frameTargets()
  fitMap(collectLatLngs(obs, siteList), 14)
}

function zoomMapToFiltered(kind) {
  if (!mapInstance) updateMap()
  const obs = kind === 'site' ? [] : getFilteredObservations()
  const siteList = kind === 'observation' ? [] : getFilteredSites()
  const pts = collectLatLngs(obs, siteList)
  if (!pts.length) {
    showToast('Aucune position à cadrer.', 'error')
    return
  }
  fitMap(pts, 12)
}

const MAP_VIS_KEY = 'cen_validation_map_visible'

function setMapVisible(on, { persist = true } = {}) {
  const section = document.getElementById('dataSection')
  if (!section) return
  if (!on && section.classList.contains('is-map-focus')) {
    section.classList.remove('is-map-focus')
    document.querySelectorAll('.tab').forEach((t) => {
      const active = t.dataset.tab === 'observations'
      t.classList.toggle('active', active)
      t.setAttribute('aria-selected', active ? 'true' : 'false')
    })
    document.getElementById('panelObservations')?.classList.add('active')
    document.getElementById('panelSites')?.classList.remove('active')
  }
  section.classList.toggle('is-map-hidden', !on)
  if (persist) sessionStorage.setItem(MAP_VIS_KEY, on ? '1' : '0')
  if (on) setTimeout(() => { updateMap(); mapInstance?.invalidateSize() }, 80)
}

/* ------------------------------------------------------------------ */
/* Donnée mise en évidence sur la carte (clic sur une ligne)            */
/* ------------------------------------------------------------------ */

let focused = null // { type, id }
let focusLayer = null

function focusPosition(type, record) {
  if (type === 'observation') {
    const pos = resolveObservationPosition(record)
    return pos ? { latlng: pos.latlng, path: [], inferred: pos.inferred } : null
  }
  const pos = sitePosition(record)
  return pos ? { latlng: pos.latlng, path: pos.linear ? pos.path : [], inferred: false } : null
}

/** Dessine l'anneau qui pulse, hors des regroupements : visible même au milieu d'un amas. */
function drawFocusHighlight() {
  if (!mapInstance) return
  if (!focusLayer) focusLayer = L.layerGroup().addTo(mapInstance)
  focusLayer.clearLayers()
  const container = mapInstance.getContainer()
  container.classList.remove('has-focus')
  if (!focused) return
  const record = findRecord(focused.type, focused.id)
  const pos = record && focusPosition(focused.type, record)
  if (!pos) return
  container.classList.add('has-focus')
  if (pos.path.length >= 2) {
    L.polyline(pos.path, { color: '#ffffff', weight: 11, opacity: 0.95, interactive: false }).addTo(focusLayer)
    L.polyline(pos.path, { color: '#d9480f', weight: 6, opacity: 1, interactive: false }).addTo(focusLayer)
  }
  const label = focused.type === 'observation'
    ? (record.nom_espece || 'Observation')
    : (record.nom_du_site || 'Site')
  const marker = L.marker(pos.latlng, {
    icon: L.divIcon({
      className: 'focus-marker',
      html: '<span class="focus-ring"></span><span class="focus-ring focus-ring-2"></span><span class="focus-dot"></span>',
      iconSize: [56, 56],
      iconAnchor: [28, 28],
      popupAnchor: [0, -14]
    }),
    zIndexOffset: 2000,
    keyboard: false
  })
    .bindTooltip(escapeHtml(String(label).split(/\s[-–—]\s/)[0]), { permanent: true, direction: 'top', offset: [0, -22], className: 'focus-label' })
    .bindPopup(focused.type === 'observation' ? observationPopup(record, pos.inferred) : sitePopup(record, pos.path.length >= 2))
    .addTo(focusLayer)
  focusLayer._focusMarker = marker
}

function clearFocus() {
  focused = null
  document.querySelectorAll('tr.is-located').forEach((tr) => tr.classList.remove('is-located'))
  if (focusLayer) focusLayer.clearLayers()
  mapInstance?.getContainer().classList.remove('has-focus')
}

function focusRecord(type, id, { openPopup = false } = {}) {
  const record = findRecord(type, id)
  if (!record) return
  const pos = focusPosition(type, record)
  document.querySelectorAll('tr.is-located').forEach((tr) => tr.classList.remove('is-located'))
  document.querySelector(`tr[data-type="${type}"][data-id="${CSS.escape(String(record.id))}"]`)?.classList.add('is-located')
  if (!pos) {
    clearFocus()
    showToast('Cette donnée n’a pas de coordonnées.', 'error')
    return
  }
  focused = { type, id: record.id }
  const section = document.getElementById('dataSection')
  if (section?.classList.contains('is-map-hidden')) setMapVisible(true)
  const toggle = document.getElementById(type === 'observation' ? 'mapShowObs' : 'mapShowSites')
  if (toggle && !toggle.checked) toggle.checked = true
  const narrow = window.matchMedia('(max-width: 1100px)').matches
  if (narrow) activateTab('map', { zoom: false })
  updateMap()
  setTimeout(() => {
    if (!mapInstance) return
    mapInstance.invalidateSize()
    if (pos.path.length >= 2) mapInstance.flyToBounds(L.latLngBounds(pos.path).pad(0.4), { maxZoom: 16, duration: 0.6 })
    else mapInstance.flyTo(pos.latlng, Math.max(mapInstance.getZoom(), 15), { duration: 0.6 })
    if (openPopup) mapInstance.once('moveend', () => focusLayer?._focusMarker?.openPopup())
    if (narrow) document.getElementById('map')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, narrow ? 180 : 40)
}

/** Grand écran avec la carte affichée : un clic sur une ligne la montre sur la carte. Sinon il ouvre la fiche. */
function rowClickShowsMap() {
  const hidden = document.getElementById('dataSection')?.classList.contains('is-map-hidden')
  return !hidden && !window.matchMedia('(max-width: 1100px)').matches
}

function syncViewState() {
  document.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.filter === validationFilter)
  })
  const select = document.getElementById('filterValidated')
  if (select && select.value !== validationFilter) select.value = validationFilter
  const tab = document.querySelector('.tab.active')?.dataset.tab || 'observations'
  document.querySelectorAll('[data-jump]').forEach((card) => {
    card.classList.toggle('is-current', card.dataset.jump === `${tab}:${validationFilter}`)
  })
  // Statut, onglet ou données changés : les listes des filtres suivent.
  refreshFacets()
}

function activateTab(tabName, { zoom = false } = {}) {
  document.querySelectorAll('.tab').forEach((t) => {
    const on = t.dataset.tab === tabName
    t.classList.toggle('active', on)
    t.setAttribute('aria-selected', on ? 'true' : 'false')
  })
  document.querySelectorAll('.panel').forEach((p) => {
    const id = p.id
    const active = (id === 'panelObservations' && tabName === 'observations') ||
      (id === 'panelSites' && tabName === 'sites')
    p.classList.toggle('active', active)
  })
  if (tabName === 'map') document.getElementById('dataSection')?.classList.remove('is-map-hidden')
  document.getElementById('dataSection')?.classList.toggle('is-map-focus', tabName === 'map')
  syncViewState()
  setTimeout(() => {
    updateMap()
    if (mapInstance) mapInstance.invalidateSize()
    if (zoom) zoomMapToSelection()
  }, 70)
}

function bindSearchAndMapControls() {
  const searchObs = document.getElementById('searchObs')
  const searchSites = document.getElementById('searchSites')
  const searchObsClear = document.getElementById('searchObsClear')
  const searchSitesClear = document.getElementById('searchSitesClear')
  const searchObsColumnEl = document.getElementById('searchObsColumn')
  const searchSitesColumnEl = document.getElementById('searchSitesColumn')
  const filterValidated = document.getElementById('filterValidated')
  const btnShowObsOnMap = document.getElementById('btnShowObsOnMap')
  const btnShowSitesOnMap = document.getElementById('btnShowSitesOnMap')
  const mapShowObs = document.getElementById('mapShowObs')
  const mapShowSites = document.getElementById('mapShowSites')

  const updateClearObsVisibility = () => {
    if (searchObsClear) searchObsClear.setAttribute('aria-hidden', searchObs && searchObs.value.trim() ? 'false' : 'true')
  }
  const updateClearSitesVisibility = () => {
    if (searchSitesClear) searchSitesClear.setAttribute('aria-hidden', searchSites && searchSites.value.trim() ? 'false' : 'true')
  }

  const applyObsFilter = () => {
    filterObsText = searchObs ? searchObs.value : ''
    searchObsColumn = searchObsColumnEl ? searchObsColumnEl.value : 'nom_espece'
    updateClearObsVisibility()
    renderObservationsTable()
    updateMap()
    updateTabCounts()
    updateSearchSuggestions()
  }
  const applySitesFilter = () => {
    filterSitesText = searchSites ? searchSites.value : ''
    searchSitesColumn = searchSitesColumnEl ? searchSitesColumnEl.value : 'nom_du_site'
    updateClearSitesVisibility()
    renderSitesTable()
    updateMap()
    updateTabCounts()
    updateSearchSuggestions()
  }

  if (searchObsClear) {
    searchObsClear.addEventListener('click', () => {
      if (searchObs) { searchObs.value = ''; searchObs.focus() }
      applyObsFilter()
    })
  }
  if (searchSitesClear) {
    searchSitesClear.addEventListener('click', () => {
      if (searchSites) { searchSites.value = ''; searchSites.focus() }
      applySitesFilter()
    })
  }

  if (filterValidated) {
    filterValidated.addEventListener('change', () => {
      validationFilter = filterValidated.value
      renderObservationsTable()
      renderSitesTable()
      updateMap()
      updateTabCounts()
      updateSearchSuggestions()
      syncViewState()
    })
  }

  document.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!filterValidated) return
      filterValidated.value = btn.dataset.filter
      filterValidated.dispatchEvent(new Event('change'))
    })
  })

  document.querySelectorAll('[data-jump]').forEach((card) => {
    card.addEventListener('click', () => {
      const [tab, filter] = card.dataset.jump.split(':')
      if (filterValidated) filterValidated.value = filter
      validationFilter = filter
      renderObservationsTable()
      renderSitesTable()
      updateTabCounts()
      updateSearchSuggestions()
      activateTab(tab, { zoom: false })
    })
  })

  if (searchObsColumnEl) searchObsColumnEl.addEventListener('change', applyObsFilter)
  if (searchObs) searchObs.addEventListener('input', applyObsFilter)
  if (searchSitesColumnEl) searchSitesColumnEl.addEventListener('change', applySitesFilter)
  if (searchSites) searchSites.addEventListener('input', applySitesFilter)

  const frameKind = (kind) => {
    updateMap()
    zoomMapToFiltered(kind)
    document.getElementById('map')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }
  if (btnShowObsOnMap) btnShowObsOnMap.addEventListener('click', () => frameKind('observation'))
  if (btnShowSitesOnMap) btnShowSitesOnMap.addEventListener('click', () => frameKind('site'))

  if (mapShowObs) mapShowObs.addEventListener('change', updateMap)
  if (mapShowSites) mapShowSites.addEventListener('change', updateMap)

  const lightboxEl = document.getElementById('lightbox')
  const lightboxCloseBtn = lightboxEl?.querySelector('.lightbox-close')
  const lightboxPrevBtn = lightboxEl?.querySelector('.lightbox-prev')
  const lightboxNextBtn = lightboxEl?.querySelector('.lightbox-next')
  if (lightboxCloseBtn) lightboxCloseBtn.addEventListener('click', closeLightbox)
  if (lightboxPrevBtn) lightboxPrevBtn.addEventListener('click', lightboxPrev)
  if (lightboxNextBtn) lightboxNextBtn.addEventListener('click', lightboxNext)
  if (lightboxEl) lightboxEl.addEventListener('click', (e) => { if (e.target === lightboxEl) closeLightbox() })
  document.addEventListener('keydown', (e) => {
    if (lightboxEl?.classList.contains('hidden')) return
    if (e.key === 'Escape') closeLightbox()
    if (e.key === 'ArrowLeft') lightboxPrev()
    if (e.key === 'ArrowRight') lightboxNext()
  })
}

function updateSearchSuggestions() {
  const listObs = document.getElementById('searchObsSuggestions')
  const listSites = document.getElementById('searchSitesSuggestions')
  const colObs = document.getElementById('searchObsColumn')
  const colSites = document.getElementById('searchSitesColumn')
  const keyObs = colObs ? colObs.value : searchObsColumn
  const keySites = colSites ? colSites.value : searchSitesColumn
  if (listObs && keyObs) {
    let list = applyValidationFilter(observations)
    const values = [...new Set(list.map(o => o[keyObs]).filter(Boolean).map(String))].sort()
    const q = filterObsText.trim().toLowerCase()
    const filtered = q ? values.filter(v => v.toLowerCase().includes(q)) : values
    listObs.innerHTML = filtered.slice(0, 50).map(v => `<option value="${v.replace(/"/g, '&quot;')}">`).join('')
  }
  if (listSites && keySites) {
    let list = applyValidationFilter(sites)
    const values = [...new Set(list.map(s => s[keySites]).filter(Boolean).map(String))].sort()
    const q = filterSitesText.trim().toLowerCase()
    const filtered = q ? values.filter(v => v.toLowerCase().includes(q)) : values
    listSites.innerHTML = filtered.slice(0, 50).map(v => `<option value="${v.replace(/"/g, '&quot;')}">`).join('')
  }
}

const OBS_CSV_KEYS = ['id', 'date', 'protocole', 'passage', 'site', 'presence', 'groupe', 'nom_espece', 'effectif', 'stade', 'sexe', 'remarques', 'latitude', 'longitude', 'observateur', 'user_id', 'photo_url', 'validated', 'validated_at', 'validated_by', 'created_at', 'updated_at']
const SITE_CSV_KEYS = ['id', 'date', 'protocole', 'nom_du_site', 'latitude', 'longitude', 'user_id', 'photo_url', 'validated', 'validated_at', 'validated_by', 'created_at', 'updated_at', 'path_coordinates', 'length_meters']

/** Jeux d'export proposés dans la fenêtre « Exporter en CSV ». */
function exportSets() {
  return {
    view: { label: 'Vue actuelle', hint: 'statut, filtres et recherche appliqués', obs: getFilteredObservations(), sites: getFilteredSites() },
    validated: { label: 'Données validées', hint: 'toutes les données validées', obs: observations.filter((o) => o.validated), sites: sites.filter((x) => x.validated) },
    all: { label: 'Tout', hint: 'toutes les données', obs: observations, sites }
  }
}

function exportCsv(setKey) {
  const set = exportSets()[setKey]
  if (!set) return
  const allCols = ['type', ...new Set([...OBS_CSV_KEYS, ...SITE_CSV_KEYS])]
  const rows = []
  set.obs.forEach((o) => {
    rows.push(['observation', ...allCols.slice(1).map((k) => escapeCsvCell(k === 'nom_espece' && o[k] != null ? formatSpecies(o[k]) : o[k]))])
  })
  set.sites.forEach((x) => {
    rows.push(['site', ...allCols.slice(1).map((k) => escapeCsvCell(typeof x[k] === 'object' && x[k] !== null ? JSON.stringify(x[k]) : x[k]))])
  })
  const content = [allCols.map(escapeCsvCell).join(','), ...rows.map((r) => r.join(','))].join('\r\n')
  const suffix = { view: 'selection', validated: 'validees', all: 'donnees' }[setKey]
  downloadCsv(`cen-corse-${suffix}-${new Date().toISOString().slice(0, 10)}.csv`, content)
  showToast(`${set.obs.length + set.sites.length} ligne${set.obs.length + set.sites.length > 1 ? 's' : ''} exportée${set.obs.length + set.sites.length > 1 ? 's' : ''}`)
}

/* ------------------------------------------------------------------ */
/* Barre de filtres                                                    */
/* ------------------------------------------------------------------ */

function fillSelect(el, values, allLabel, current, { disabledLabel = '' } = {}) {
  if (!el) return
  if (disabledLabel) {
    el.innerHTML = `<option value="">${disabledLabel}</option>`
    el.value = ''
    el.disabled = true
    return
  }
  el.disabled = false
  const counts = new Map()
  values.forEach((v) => { if (v) counts.set(v, (counts.get(v) || 0) + 1) })
  const sorted = [...counts.keys()].sort((x, y) => x.localeCompare(y, 'fr'))
  el.innerHTML = `<option value="">${allLabel}</option>` +
    sorted.map((v) => `<option value="${escapeHtml(v)}">${escapeHtml(v)} (${counts.get(v)})</option>`).join('')
  el.value = counts.has(current) ? current : ''
}

/**
 * Listes des filtres calculées sur les données qui existent encore, pour l'onglet affiché
 * (observations ou sites) et le statut choisi (Toutes / À valider / Validées).
 * Chaque liste tient compte des autres filtres actifs, pas d'elle-même.
 * Un choix qui ne correspond plus à rien (ex. après une suppression) est retiré.
 * Retourne true si un filtre a été retiré.
 */
function populateFilterOptions() {
  const tab = document.querySelector('.tab.active')?.dataset.tab
  const kind = tab === 'sites' ? 'site' : 'observation'
  const base = applyValidationFilter(kind === 'site' ? sites : observations)
  const without = (key) => {
    const saved = filters[key]
    filters[key] = ''
    const list = applyAdvancedFilters(base, kind)
    filters[key] = saved
    return list
  }
  const siteName = (r) => (kind === 'site' ? r.nom_du_site : r.site)
  const statusWord = validationFilter === 'pending' ? 'à valider' : validationFilter === 'validated' ? 'validées' : ''
  const allLabel = statusWord ? `Tous (${statusWord})` : 'Tous'
  const notForSites = kind === 'site' ? 'Sans objet pour les sites' : ''
  fillSelect(document.getElementById('fObservateur'), without('observateur').map((o) => o.observateur), allLabel, filters.observateur, { disabledLabel: notForSites })
  fillSelect(document.getElementById('fGroupe'), without('groupe').map((o) => o.groupe), allLabel, filters.groupe, { disabledLabel: notForSites })
  fillSelect(document.getElementById('fProtocole'), without('protocole').map((r) => r.protocole), allLabel, filters.protocole)
  fillSelect(document.getElementById('fSite'), without('site').map(siteName), allLabel, filters.site)
  let dropped = false
  const ids = { observateur: 'fObservateur', groupe: 'fGroupe', protocole: 'fProtocole', site: 'fSite' }
  Object.entries(ids).forEach(([key, id]) => {
    const el = document.getElementById(id)
    if (filters[key] && el && !el.disabled && el.value !== filters[key]) {
      filters[key] = ''
      dropped = true
    }
  })
  updateFiltersBadge()
  return dropped
}

function updateFiltersBadge() {
  const n = activeFilterCount()
  const badge = document.getElementById('filtersCount')
  if (badge) {
    badge.textContent = n ? `${n} actif${n > 1 ? 's' : ''}` : ''
    badge.classList.toggle('hidden', !n)
  }
}

/** Recalcule les listes ; si un filtre devenu vide a été retiré, réaffiche les données. */
function refreshFacets() {
  if (populateFilterOptions()) {
    renderObservationsTable()
    renderSitesTable()
    updateMap()
    updateTabCounts()
  }
}

function applyFiltersChange() {
  renderObservationsTable()
  renderSitesTable()
  updateMap()
  updateTabCounts()
  updateSearchSuggestions()
  refreshFacets()
}

function bindFilters() {
  const map = { fDateFrom: 'from', fDateTo: 'to', fObservateur: 'observateur', fGroupe: 'groupe', fProtocole: 'protocole', fSite: 'site' }
  Object.entries(map).forEach(([id, key]) => {
    const el = document.getElementById(id)
    if (!el) return
    el.addEventListener('change', () => {
      filters[key] = el.value
      applyFiltersChange()
    })
  })
  document.getElementById('fReset')?.addEventListener('click', () => {
    Object.keys(filters).forEach((k) => { filters[k] = '' })
    Object.keys(map).forEach((id) => { const el = document.getElementById(id); if (el) el.value = '' })
    applyFiltersChange()
  })
  // Sur téléphone, la barre de filtres est repliée au départ.
  const panel = document.getElementById('filtersPanel')
  if (panel && window.matchMedia('(max-width: 760px)').matches) panel.open = false
}

function setupTabs() {
  document.querySelectorAll('.tab').forEach(tab => {
    tab.addEventListener('click', () => {
      activateTab(tab.dataset.tab, { zoom: tab.dataset.tab === 'map' })
    })
  })
}

async function enterIfAdmin() {
  const { ok, reason } = await getAdminSession()
  if (ok) {
    showApp()
    return
  }
  if (reason) await revokeAccess()
  hideApp(reason)
}

loginForm.addEventListener('submit', async (e) => {
  e.preventDefault()
  showError(loginError, '')
  const password = loginPasswordInput.value
  if (!password) {
    showError(loginError, 'Saisissez le mot de passe.')
    return
  }
  loginSubmit.disabled = true
  const { error } = await supabase.auth.signInWithPassword({ email: VALIDATION_EMAIL, password })
  loginSubmit.disabled = false
  if (error) {
    console.error('Connexion:', error)
    const msg = (error.message || '').toLowerCase()
    if (msg.includes('not confirmed')) {
      showError(loginError, 'Le compte du registre n’est pas confirmé (Supabase > Authentication > Users).')
    } else if (msg.includes('invalid login credentials')) {
      showError(loginError, 'Mot de passe incorrect.')
    } else {
      showError(loginError, 'Connexion impossible : ' + (error.message || 'erreur inconnue.'))
    }
    return
  }
  await enterIfAdmin()
})

const togglePasswordBtn = document.getElementById('togglePassword')
if (togglePasswordBtn) {
  togglePasswordBtn.addEventListener('click', () => {
    const show = loginPasswordInput.type === 'password'
    loginPasswordInput.type = show ? 'text' : 'password'
    const label = show ? 'Masquer le mot de passe' : 'Afficher le mot de passe'
    togglePasswordBtn.setAttribute('aria-pressed', String(show))
    togglePasswordBtn.setAttribute('aria-label', label)
    togglePasswordBtn.title = label
    loginPasswordInput.focus()
  })
}

document.getElementById('btnExport')?.addEventListener('click', openExportModal)

function openExportModal() {
  const overlay = document.getElementById('exportModal')
  const box = document.getElementById('exportChoices')
  if (!overlay || !box) return
  const sets = exportSets()
  const plural = (n, w) => `${n} ${w}${n > 1 ? 's' : ''}`
  box.innerHTML = Object.entries(sets).map(([key, set], i) => `
    <label class="export-choice">
      <input type="radio" name="exportSet" value="${key}" ${i === 0 ? 'checked' : ''} />
      <span class="export-choice-text">
        <strong>${set.label}</strong>
        <span>${plural(set.obs.length, 'observation')} · ${plural(set.sites.length, 'site')} — ${set.hint}</span>
      </span>
    </label>`).join('')
  overlay.classList.remove('hidden')
}

function closeExportModal() {
  document.getElementById('exportModal')?.classList.add('hidden')
}

function confirmExportModal() {
  const choice = document.querySelector('input[name="exportSet"]:checked')
  if (choice) exportCsv(choice.value)
  closeExportModal()
}

setupTabs()

bindSearchAndMapControls()
bindSelectionToolbar()
bindFilters()
bindTableEvents(tbodyObservations, 'observation')
bindTableEvents(tbodySites, 'site')

const btnRefresh = document.getElementById('btnRefresh')
if (btnRefresh) btnRefresh.addEventListener('click', () => loadData())

const btnShowMap = document.getElementById('btnShowMap')
const btnHideMap = document.getElementById('btnHideMap')
if (btnShowMap) btnShowMap.addEventListener('click', () => setMapVisible(true))
if (btnHideMap) btnHideMap.addEventListener('click', () => setMapVisible(false))
if (sessionStorage.getItem(MAP_VIS_KEY) === '0') setMapVisible(false, { persist: false })

let pendingDelete = null

/** Ouvre la confirmation de suppression pour une ou plusieurs lignes (ids : identifiant ou tableau). */
function openDeleteModal(ids, type) {
  const list = (Array.isArray(ids) ? ids : [ids]).map((id) => findRecord(type, id)).filter(Boolean)
  if (!list.length) return
  pendingDelete = { ids: list.map((r) => r.id), type }
  const n = list.length
  const title = document.getElementById('deleteModalTitle')
  const message = document.getElementById('deleteModalMessage')
  const confirmBtn = document.getElementById('deleteModalConfirm')
  if (title) title.textContent = n > 1 ? `Supprimer ${n} ${type === 'observation' ? 'observations' : 'sites'}` : 'Supprimer'
  if (confirmBtn) confirmBtn.textContent = n > 1 ? `Supprimer les ${n}` : 'Supprimer'
  if (message) {
    if (n === 1) {
      const r = list[0]
      const label = type === 'observation' ? (r.nom_espece || 'cette observation') : (r.nom_du_site || 'ce site')
      message.textContent = type === 'observation'
        ? `Supprimer définitivement l’observation « ${label} » ? Cette action est irréversible.`
        : `Supprimer définitivement le site « ${label} » ? Cette action est irréversible.`
    } else {
      const names = list.slice(0, 5).map((r) => (type === 'observation' ? r.nom_espece : r.nom_du_site) || '(sans nom)')
      const more = n > 5 ? ` et ${n - 5} autre${n - 5 > 1 ? 's' : ''}` : ''
      message.textContent = `Supprimer définitivement ces ${n} ${type === 'observation' ? 'observations' : 'sites'} (${names.join(', ')}${more}) ? Cette action est irréversible.`
    }
  }
  document.getElementById('deleteModal')?.classList.remove('hidden')
}

function closeDeleteModal() {
  document.getElementById('deleteModal')?.classList.add('hidden')
  pendingDelete = null
}

async function confirmDeleteModal() {
  if (!pendingDelete) return
  const { ids, type } = pendingDelete
  const confirmBtn = document.getElementById('deleteModalConfirm')
  if (confirmBtn) confirmBtn.disabled = true
  const snapshots = ids.map((id) => findRecord(type, id)).filter(Boolean).map((r) => ({ ...r }))
  const { data, error } = await supabase.from(TABLE_OF[type]).delete().in('id', ids).select('id')
  if (confirmBtn) confirmBtn.disabled = false
  if (error || !data || data.length === 0) {
    console.error('Suppression:', error)
    showToast('Suppression refusée par la base : votre compte doit avoir le rôle admin.', 'error')
    return
  }
  const deleted = new Set(data.map((d) => String(d.id)))
  const gone = snapshots.filter((s) => deleted.has(String(s.id)))
  // Copie complète de chaque ligne dans le journal : permet de la retrouver si la suppression était une erreur.
  writeJournal(type, gone.map((s) => s.id), 'suppression',
    Object.fromEntries(gone.map((s) => [s.id, { ligne_supprimee: { avant: s, apres: null } }])))
  const set = type === 'observation' ? selectedObsIds : selectedSiteIds
  gone.forEach((s) => set.delete(s.id))
  if (type === 'observation') observations = observations.filter((o) => !deleted.has(String(o.id)))
  else sites = sites.filter((s) => !deleted.has(String(s.id)))
  closeDeleteModal()
  if (sheetState && deleted.has(String(sheetState.id))) closeSheet({ force: true })
  populateFilterOptions()
  rerenderAll()
  const n = gone.length
  const failed = ids.length - n
  showToast(
    (type === 'observation' ? `${n} observation${n > 1 ? 's' : ''} supprimée${n > 1 ? 's' : ''}` : `${n} site${n > 1 ? 's' : ''} supprimé${n > 1 ? 's' : ''}`) +
      (failed ? ` · ${failed} refusée${failed > 1 ? 's' : ''} par la base` : ''),
    failed ? 'error' : 'success'
  )
}

function deleteSelection(type) {
  const set = type === 'observation' ? selectedObsIds : selectedSiteIds
  const visible = type === 'observation' ? getFilteredObservations() : getFilteredSites()
  const ids = visible.filter((r) => set.has(r.id)).map((r) => r.id)
  if (ids.length) openDeleteModal(ids, type)
}


function bindSelectionToolbar() {
  const byId = (id) => document.getElementById(id)
  if (byId('btnObsSelectAll')) byId('btnObsSelectAll').addEventListener('click', selectAllObservation)
  if (byId('btnObsDeselectAll')) byId('btnObsDeselectAll').addEventListener('click', deselectAllObservation)
  if (byId('btnObsInvert')) byId('btnObsInvert').addEventListener('click', invertSelectionObservation)
  if (byId('btnSiteSelectAll')) byId('btnSiteSelectAll').addEventListener('click', selectAllSite)
  if (byId('btnSiteDeselectAll')) byId('btnSiteDeselectAll').addEventListener('click', deselectAllSite)
  if (byId('btnSiteInvert')) byId('btnSiteInvert').addEventListener('click', invertSelectionSite)
  byId('btnObsValidateSel')?.addEventListener('click', () => validateSelection('observation', true))
  byId('btnObsUnvalidateSel')?.addEventListener('click', () => validateSelection('observation', false))
  byId('btnSiteValidateSel')?.addEventListener('click', () => validateSelection('site', true))
  byId('btnSiteUnvalidateSel')?.addEventListener('click', () => validateSelection('site', false))
  byId('btnObsDeleteSel')?.addEventListener('click', () => deleteSelection('observation'))
  byId('btnSiteDeleteSel')?.addEventListener('click', () => deleteSelection('site'))
  if (byId('btnZoomToSelection')) byId('btnZoomToSelection').addEventListener('click', () => {
    updateMap()
    zoomMapToSelection()
  })
}

const exportModal = document.getElementById('exportModal')
const exportModalConfirm = document.getElementById('exportModalConfirm')
const exportModalCancel = document.getElementById('exportModalCancel')
if (exportModalConfirm) exportModalConfirm.addEventListener('click', confirmExportModal)
if (exportModalCancel) exportModalCancel.addEventListener('click', closeExportModal)
if (exportModal) exportModal.addEventListener('click', (e) => { if (e.target === exportModal) closeExportModal() })

const deleteModal = document.getElementById('deleteModal')
const deleteModalConfirm = document.getElementById('deleteModalConfirm')
const deleteModalCancel = document.getElementById('deleteModalCancel')
if (deleteModalConfirm) deleteModalConfirm.addEventListener('click', confirmDeleteModal)
if (deleteModalCancel) deleteModalCancel.addEventListener('click', closeDeleteModal)
if (deleteModal) deleteModal.addEventListener('click', (e) => { if (e.target === deleteModal) closeDeleteModal() })

/* ------------------------------------------------------------------ */
/* Fiche détaillée : voir, corriger, valider, historique               */
/* ------------------------------------------------------------------ */

const OBS_FIELDS = [
  { key: 'groupe', label: 'Groupe', kind: 'select', options: GROUPE_OPTIONS },
  { key: 'nom_espece', label: 'Espèce', kind: 'species', wide: true },
  { key: 'date', label: 'Date d’observation', kind: 'date' },
  { key: 'site', label: 'Site', kind: 'text', suggest: () => sites.map((s) => s.nom_du_site).concat(observations.map((o) => o.site)) },
  { key: 'protocole', label: 'Protocole', kind: 'select', options: PROTOCOLE_OPTIONS },
  { key: 'passage', label: 'Passage', kind: 'text' },
  { key: 'effectif', label: 'Effectif', kind: 'text' },
  { key: 'stade', label: 'Stade', kind: 'select', options: STADE_OPTIONS, allowEmpty: true },
  { key: 'sexe', label: 'Sexe', kind: 'select', options: SEXE_OPTIONS, allowEmpty: true },
  { key: 'observateur', label: 'Observateur', kind: 'text', suggest: () => observations.map((o) => o.observateur) },
  { key: 'presence', label: 'Présence constatée', kind: 'bool' },
  { key: 'remarques', label: 'Remarques', kind: 'textarea', wide: true },
  { key: 'latitude', label: 'Latitude', kind: 'number' },
  { key: 'longitude', label: 'Longitude', kind: 'number' }
]

const SITE_FIELDS = [
  { key: 'nom_du_site', label: 'Nom du site', kind: 'text', wide: true },
  { key: 'date', label: 'Date', kind: 'date' },
  { key: 'protocole', label: 'Protocole', kind: 'select', options: PROTOCOLE_OPTIONS },
  { key: 'latitude', label: 'Latitude', kind: 'number' },
  { key: 'longitude', label: 'Longitude', kind: 'number' }
]

const FIELD_LABELS = Object.fromEntries([...OBS_FIELDS, ...SITE_FIELDS].map((f) => [f.key, f.label]))

let sheetState = null // { type, id }
let sheetMap = null
let sheetMarker = null
let sheetLine = null
let speciesByGroup = null
let speciesLoading = null

function sheetFields(type) {
  return type === 'observation' ? OBS_FIELDS : SITE_FIELDS
}

function isLinearSite(record) {
  return parsePath(record && record.path_coordinates).length >= 2
}

function normalizeText(s) {
  return String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

function uniqueSorted(values) {
  return [...new Set(values.filter(Boolean).map(String))].sort((a, b) => a.localeCompare(b, 'fr'))
}

function fieldInputHtml(f, record) {
  const id = `sf_${f.key}`
  const raw = record[f.key]
  const val = raw == null ? '' : String(raw)
  switch (f.kind) {
    case 'select': {
      const opts = [...f.options]
      if (val && !opts.includes(val)) opts.unshift(val)
      return `<select id="${id}" name="${f.key}">
        ${f.allowEmpty || !val ? '<option value="">—</option>' : ''}
        ${opts.map((o) => `<option value="${escapeHtml(o)}" ${o === val ? 'selected' : ''}>${escapeHtml(o === 'POPReptile' ? 'POP Reptile' : o === 'POPAmphibien' ? 'POP Amphibien' : o)}</option>`).join('')}
      </select>`
    }
    case 'species':
      return `<input type="text" id="${id}" name="${f.key}" value="${escapeHtml(val)}" list="speciesSuggestions" placeholder="Tapez un nom français ou latin…" />
        <datalist id="speciesSuggestions"></datalist>
        <span class="field-help" id="speciesHelp">Choisissez le groupe puis tapez quelques lettres.</span>`
    case 'date': {
      const day = dayOf(val)
      if (val && !day) return `<input type="text" id="${id}" name="${f.key}" value="${escapeHtml(val)}" />`
      return `<input type="date" id="${id}" name="${f.key}" value="${day}" />`
    }
    case 'bool':
      return `<label class="check-field"><input type="checkbox" id="${id}" name="${f.key}" ${raw ? 'checked' : ''} /> Oui</label>`
    case 'textarea':
      return `<textarea id="${id}" name="${f.key}" rows="3">${escapeHtml(val)}</textarea>`
    case 'number':
      return `<input type="number" step="any" inputmode="decimal" id="${id}" name="${f.key}" value="${escapeHtml(val)}" />`
    default: {
      const listId = f.suggest ? `list_${f.key}` : ''
      const list = f.suggest ? `<datalist id="${listId}">${uniqueSorted(f.suggest()).map((v) => `<option value="${escapeHtml(v)}">`).join('')}</datalist>` : ''
      return `<input type="text" id="${id}" name="${f.key}" value="${escapeHtml(val)}" ${listId ? `list="${listId}"` : ''} />${list}`
    }
  }
}

/** Valeur saisie dans le formulaire, convertie dans le type de la colonne. */
function readField(f, record) {
  const el = document.getElementById(`sf_${f.key}`)
  if (!el) return record[f.key]
  if (f.kind === 'bool') return el.checked
  const v = el.value.trim()
  if (f.kind === 'number') {
    if (v === '') return null
    const n = parseFloat(v.replace(',', '.'))
    return Number.isFinite(n) ? n : record[f.key]
  }
  if (f.kind === 'date' && el.type === 'date') {
    const orig = record[f.key]
    // Garde la valeur d'origine (avec l'heure éventuelle) si le jour n'a pas changé.
    if (dayOf(orig) === v) return orig
    return v || null
  }
  if (v === '' && (record[f.key] == null || record[f.key] === '')) return record[f.key]
  return v === '' ? null : v
}

function sameValue(a, b) {
  if (a == null && b == null) return true
  if (typeof a === 'number' || typeof b === 'number') return Number(a) === Number(b)
  if (typeof a === 'boolean' || typeof b === 'boolean') return !!a === !!b
  return String(a ?? '') === String(b ?? '')
}

function collectChanges() {
  if (!sheetState) return {}
  const record = findRecord(sheetState.type, sheetState.id)
  if (!record) return {}
  const changes = {}
  sheetFields(sheetState.type).forEach((f) => {
    if (sheetState.type === 'site' && isLinearSite(record) && (f.key === 'latitude' || f.key === 'longitude')) return
    const next = readField(f, record)
    if (!sameValue(record[f.key], next)) changes[f.key] = { avant: record[f.key] ?? null, apres: next }
  })
  return changes
}

function updateSaveButton() {
  const btn = document.getElementById('sheetSave')
  if (!btn) return
  const n = Object.keys(collectChanges()).length
  btn.disabled = n === 0
  btn.textContent = n ? `Enregistrer (${n})` : 'Enregistrer'
}

function renderSheetHeader(record, type) {
  const kicker = document.getElementById('sheetKicker')
  const title = document.getElementById('sheetTitle')
  const status = document.getElementById('sheetStatus')
  const toggle = document.getElementById('sheetToggleValidation')
  if (kicker) kicker.textContent = type === 'observation' ? 'Observation' : (isLinearSite(record) ? 'Transect' : 'Site')
  if (title) title.innerHTML = type === 'observation'
    ? (record.nom_espece ? speciesHtml(record.nom_espece) : 'Espèce non renseignée')
    : escapeHtml(record.nom_du_site || 'Site sans nom')
  if (status) {
    const by = record.validated_by ? ` par ${escapeHtml(record.validated_by)}` : ''
    status.innerHTML = record.validated
      ? `<span class="status-pill yes">Validée</span> le ${escapeHtml(formatDate(record.validated_at))}${by}`
      : '<span class="status-pill no">À valider</span>'
  }
  if (toggle) {
    toggle.textContent = record.validated ? 'Retirer la validation' : 'Valider'
    toggle.className = record.validated ? 'btn btn-outline' : 'btn btn-validate'
  }
}

function renderSheetForm(record, type) {
  const form = document.getElementById('sheetForm')
  if (!form) return
  const linear = type === 'site' && isLinearSite(record)
  const fields = sheetFields(type).filter((f) => !(linear && (f.key === 'latitude' || f.key === 'longitude')))
  form.innerHTML = fields.map((f) => `
    <div class="form-field ${f.wide ? 'is-wide' : ''}">
      <label for="sf_${f.key}">${f.label}</label>
      ${fieldInputHtml(f, record)}
    </div>`).join('') +
    `<p class="form-meta">Saisie le ${escapeHtml(formatDate(record.created_at))}${record.updated_at ? ` · modifiée le ${escapeHtml(formatDate(record.updated_at))}` : ''}</p>`
  updateSaveButton()
  if (type === 'observation') updateSpeciesSuggestions()
}

function renderSheetPhotos(record) {
  const box = document.getElementById('sheetPhotos')
  if (!box) return
  const urls = getPhotoUrls(record)
  box.classList.toggle('hidden', !urls.length)
  box.innerHTML = urls.map((u, i) => `<button type="button" class="sheet-photo" data-index="${i}"><img src="${escapeHtml(u)}" alt="Photo ${i + 1}" /></button>`).join('')
}

function renderSheetMap(record, type) {
  const el = document.getElementById('sheetMap')
  const hint = document.getElementById('sheetMapHint')
  if (!el || typeof L === 'undefined') return
  if (!sheetMap) {
    sheetMap = L.map(el, { scrollWheelZoom: true, attributionControl: false })
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19 }).addTo(sheetMap)
    sheetMap.on('click', (e) => {
      // Clic sur la carte : place ou déplace le point (pas pour un transect).
      if (!sheetState || sheetLine) return
      placeSheetMarker(e.latlng, { fromUser: true })
    })
  }
  if (sheetMarker) { sheetMap.removeLayer(sheetMarker); sheetMarker = null }
  if (sheetLine) { sheetMap.removeLayer(sheetLine); sheetLine = null }

  const linear = type === 'site' && isLinearSite(record)
  if (linear) {
    const path = parsePath(record.path_coordinates)
    sheetLine = L.polyline(path, { color: '#9a6700', weight: 5 }).addTo(sheetMap)
    if (hint) hint.textContent = 'Tracé du transect (non modifiable ici).'
    setTimeout(() => { sheetMap.invalidateSize(); sheetMap.fitBounds(sheetLine.getBounds().pad(0.3)) }, 60)
    return
  }
  const pos = toLatLng(record.latitude, record.longitude)
  if (pos) {
    placeSheetMarker(L.latLng(pos[0], pos[1]))
    if (hint) hint.textContent = 'Déplacez le point pour corriger la position.'
    setTimeout(() => { sheetMap.invalidateSize(); sheetMap.setView(pos, 15) }, 60)
  } else {
    if (hint) hint.textContent = 'Pas de coordonnées : cliquez sur la carte pour placer le point.'
    setTimeout(() => { sheetMap.invalidateSize(); sheetMap.setView(CORSICA_CENTER, 8) }, 60)
  }
}

function placeSheetMarker(latlng, { fromUser = false } = {}) {
  if (!sheetMap) return
  if (!sheetMarker) {
    sheetMarker = L.marker(latlng, { draggable: true }).addTo(sheetMap)
    sheetMarker.on('dragend', () => writeLatLngInputs(sheetMarker.getLatLng()))
  } else {
    sheetMarker.setLatLng(latlng)
  }
  const hint = document.getElementById('sheetMapHint')
  if (hint) hint.textContent = 'Déplacez le point ou cliquez sur la carte pour corriger la position.'
  if (fromUser) writeLatLngInputs(latlng)
}

function writeLatLngInputs(latlng) {
  const lat = document.getElementById('sf_latitude')
  const lng = document.getElementById('sf_longitude')
  if (lat) lat.value = latlng.lat.toFixed(6)
  if (lng) lng.value = latlng.lng.toFixed(6)
  updateSaveButton()
}

const ACTION_LABELS = { validation: 'Validée', retrait: 'Validation retirée', modification: 'Modifiée', suppression: 'Supprimée' }

function formatChangeValue(v) {
  if (v == null || v === '') return '(vide)'
  if (typeof v === 'boolean') return v ? 'Oui' : 'Non'
  if (typeof v === 'object') return 'ligne complète'
  return String(v)
}

async function loadSheetHistory(record, type) {
  const list = document.getElementById('sheetHistory')
  if (!list) return
  const base = [`<li><span class="history-when">${escapeHtml(formatDate(record.created_at))}</span> Saisie sur le terrain${record.observateur ? ` par ${escapeHtml(record.observateur)}` : ''}</li>`]
  if (!trackingAvailable) {
    list.innerHTML = base.join('') + '<li class="history-off">Historique détaillé désactivé : migration de traçabilité à exécuter dans Supabase.</li>'
    return
  }
  list.innerHTML = base.join('') + '<li class="history-off">Chargement…</li>'
  const { data, error } = await supabase
    .from('validation_journal')
    .select('created_at, action, author, changes')
    .eq('table_name', TABLE_OF[type])
    .eq('record_id', String(record.id))
    .order('created_at', { ascending: true })
  if (!sheetState || String(sheetState.id) !== String(record.id)) return
  if (error) {
    list.innerHTML = base.join('') + `<li class="history-off">Historique illisible : ${escapeHtml(error.message)}</li>`
    return
  }
  const items = (data || []).map((h) => {
    const changes = h.changes && typeof h.changes === 'object'
      ? Object.entries(h.changes).map(([k, c]) => `<li><strong>${escapeHtml(FIELD_LABELS[k] || k)}</strong> : ${escapeHtml(formatChangeValue(c && c.avant))} → ${escapeHtml(formatChangeValue(c && c.apres))}</li>`).join('')
      : ''
    return `<li><span class="history-when">${escapeHtml(formatDate(h.created_at))}</span> ${ACTION_LABELS[h.action] || escapeHtml(h.action)}${h.author ? ` par ${escapeHtml(h.author)}` : ''}${changes ? `<ul class="history-changes">${changes}</ul>` : ''}</li>`
  })
  list.innerHTML = base.concat(items).join('')
}

function openSheet(type, id) {
  const record = findRecord(type, id)
  if (!record) return
  if (sheetState && !closeSheet()) return
  sheetState = { type, id: record.id }
  const overlay = document.getElementById('sheet')
  overlay.classList.remove('hidden')
  overlay.setAttribute('aria-hidden', 'false')
  document.body.classList.add('sheet-open')
  renderSheetHeader(record, type)
  renderSheetPhotos(record)
  renderSheetForm(record, type)
  renderSheetMap(record, type)
  loadSheetHistory(record, type)
  document.querySelectorAll('tr.is-open').forEach((tr) => tr.classList.remove('is-open'))
  document.querySelector(`tr[data-type="${type}"][data-id="${CSS.escape(String(record.id))}"]`)?.classList.add('is-open')
  if (type === 'observation') ensureSpeciesLoaded()
  // La donnée ouverte est aussi mise en évidence sur la grande carte.
  if (focusPosition(type, record)) { focused = { type, id: record.id }; drawFocusHighlight() }
}

/** Retourne false si l'utilisateur garde la fiche ouverte (modifications non enregistrées). */
function closeSheet({ force = false } = {}) {
  if (!sheetState) return true
  if (!force && Object.keys(collectChanges()).length && !window.confirm('Abandonner les modifications non enregistrées ?')) return false
  sheetState = null
  const overlay = document.getElementById('sheet')
  overlay?.classList.add('hidden')
  overlay?.setAttribute('aria-hidden', 'true')
  document.body.classList.remove('sheet-open')
  document.querySelectorAll('tr.is-open').forEach((tr) => tr.classList.remove('is-open'))
  return true
}

/** Après une validation ou un retrait : met à jour l'en-tête et l'historique sans effacer une saisie en cours. */
function refreshSheetIfOpen() {
  if (!sheetState) return
  const record = findRecord(sheetState.type, sheetState.id)
  if (!record) { closeSheet({ force: true }); return }
  renderSheetHeader(record, sheetState.type)
  if (!Object.keys(collectChanges()).length) renderSheetForm(record, sheetState.type)
  loadSheetHistory(record, sheetState.type)
}

async function saveSheet() {
  if (!sheetState) return
  const { type, id } = sheetState
  const record = findRecord(type, id)
  const changes = collectChanges()
  const keys = Object.keys(changes)
  if (!record || !keys.length) return
  if (trackingAvailable && !(await askValidatorName())) return
  const payload = Object.fromEntries(keys.map((k) => [k, changes[k].apres]))
  if (trackingAvailable) payload.updated_at = new Date().toISOString()
  const btn = document.getElementById('sheetSave')
  if (btn) btn.disabled = true
  const { data, error } = await supabase.from(TABLE_OF[type]).update(payload).eq('id', record.id).select()
  if (error || !data || !data.length) {
    console.error('Modification:', error)
    showToast('Enregistrement refusé' + (error ? ` : ${error.message}` : '.'), 'error')
    updateSaveButton()
    return
  }
  Object.assign(record, data[0])
  await writeJournal(type, [record.id], 'modification', { [record.id]: changes })
  populateFilterOptions()
  rerenderAll()
  renderSheetHeader(record, type)
  renderSheetForm(record, type)
  renderSheetMap(record, type)
  loadSheetHistory(record, type)
  showToast(keys.length > 1 ? `${keys.length} champs corrigés` : `${FIELD_LABELS[keys[0]] || keys[0]} corrigé`)
}

/* Suggestions d'espèces : référentiel de l'app (chargé à la première fiche ouverte). */
function ensureSpeciesLoaded() {
  if (speciesByGroup || speciesLoading) return speciesLoading
  speciesLoading = fetch('taxon/species-by-group.json')
    .then((r) => (r.ok ? r.json() : {}))
    .catch(() => ({}))
    .then((json) => {
      speciesByGroup = json || {}
      updateSpeciesSuggestions()
    })
  return speciesLoading
}

function updateSpeciesSuggestions() {
  const input = document.getElementById('sf_nom_espece')
  const list = document.getElementById('speciesSuggestions')
  const help = document.getElementById('speciesHelp')
  if (!input || !list) return
  const groupe = document.getElementById('sf_groupe')?.value || ''
  const q = normalizeText(input.value.trim())
  const fromData = observations.filter((o) => !groupe || o.groupe === groupe).map((o) => o.nom_espece)
  const local = [...(CORSE_SPECIES[groupe] || (groupe ? [] : Object.values(CORSE_SPECIES).flat())), ...fromData]
  const ref = speciesByGroup ? (groupe ? (speciesByGroup[groupe] || []) : []) : []
  const pool = uniqueSorted(local).concat(ref)
  const seen = new Set()
  const matches = []
  for (const name of pool) {
    if (!name || seen.has(name)) continue
    if (q && !normalizeText(name).includes(q)) continue
    seen.add(name)
    matches.push(name)
    if (matches.length >= 40) break
  }
  list.innerHTML = matches.map((v) => `<option value="${escapeHtml(v)}">`).join('')
  if (help) {
    help.textContent = !speciesByGroup
      ? 'Chargement du référentiel des espèces…'
      : (groupe ? `${matches.length >= 40 ? '40+' : matches.length} suggestion${matches.length > 1 ? 's' : ''} pour « ${groupe} ».` : 'Choisissez le groupe pour voir tout le référentiel.')
  }
}

function bindSheet() {
  const overlay = document.getElementById('sheet')
  const form = document.getElementById('sheetForm')
  overlay?.addEventListener('click', (e) => { if (e.target === overlay) closeSheet() })
  document.getElementById('sheetClose')?.addEventListener('click', () => closeSheet())
  form?.addEventListener('submit', (e) => { e.preventDefault(); saveSheet() })
  form?.addEventListener('input', (e) => {
    if (e.target.id === 'sf_nom_espece') updateSpeciesSuggestions()
    if ((e.target.id === 'sf_latitude' || e.target.id === 'sf_longitude') && sheetMap) {
      const pos = toLatLng(document.getElementById('sf_latitude')?.value, document.getElementById('sf_longitude')?.value)
      if (pos) { placeSheetMarker(L.latLng(pos[0], pos[1])); sheetMap.panTo(pos) }
    }
    updateSaveButton()
  })
  form?.addEventListener('change', (e) => {
    if (e.target.id === 'sf_groupe') updateSpeciesSuggestions()
    updateSaveButton()
  })
  document.getElementById('sheetToggleValidation')?.addEventListener('click', () => {
    if (!sheetState) return
    const record = findRecord(sheetState.type, sheetState.id)
    if (record) setValidated(sheetState.type, [record.id], !record.validated)
  })
  document.getElementById('sheetDelete')?.addEventListener('click', () => {
    if (sheetState) openDeleteModal(sheetState.id, sheetState.type)
  })
  document.getElementById('sheetPhotos')?.addEventListener('click', (e) => {
    const btn = e.target.closest('.sheet-photo')
    if (!btn || !sheetState) return
    const record = findRecord(sheetState.type, sheetState.id)
    if (record) openLightbox(getPhotoUrls(record), parseInt(btn.dataset.index, 10) || 0)
  })
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !sheetState) return
    if (!document.getElementById('lightbox')?.classList.contains('hidden')) return
    if (!document.getElementById('deleteModal')?.classList.contains('hidden')) return
    closeSheet()
  })
}

bindSheet()

// Session restée ouverte mais abandonnée depuis plus de 30 min : on la ferme avant d'entrer.
if (inactiveTooLong()) {
  revokeAccess().then(() => {
    localStorage.removeItem(ACTIVITY_KEY)
    hideApp('Session fermée après 30 minutes sans activité.')
  })
} else {
  enterIfAdmin()
}
