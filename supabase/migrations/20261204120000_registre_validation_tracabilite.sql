-- =====================================================================
-- Registre de validation — traçabilité. À exécuter UNE FOIS dans Supabase :
--   Dashboard > SQL Editor > New query > coller ce fichier > Run
--
-- 1. Ajoute « validé par » et « modifié le » aux observations et aux sites.
-- 2. Crée le journal validation_journal : chaque validation, retrait,
--    modification ou suppression faite depuis la page de validation y est
--    inscrite (qui, quand, quels champs avant / après).
--    Le journal est en lecture + ajout seulement pour les admins : personne
--    ne peut le modifier ni l'effacer depuis l'API.
--
-- Le script est idempotent : il peut être relancé sans risque.
-- Prérequis : 20261129120000_securite_rls_admin_et_suppression_compte.sql
-- (fonction public.is_admin()).
-- =====================================================================

alter table if exists public.observations add column if not exists validated_by text;
alter table if exists public.observations add column if not exists updated_at timestamptz;
alter table if exists public.observation_sites add column if not exists validated_by text;
alter table if exists public.observation_sites add column if not exists updated_at timestamptz;

create table if not exists public.validation_journal (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  table_name text not null check (table_name in ('observations', 'observation_sites')),
  record_id text not null,
  action text not null check (action in ('validation', 'retrait', 'modification', 'suppression')),
  author text,
  changes jsonb
);

create index if not exists validation_journal_record_idx
  on public.validation_journal (table_name, record_id, created_at desc);

alter table public.validation_journal enable row level security;

revoke all on public.validation_journal from anon;
revoke update, delete, truncate on public.validation_journal from authenticated;
grant select, insert on public.validation_journal to authenticated;

drop policy if exists "validation_journal_admin_select" on public.validation_journal;
create policy "validation_journal_admin_select" on public.validation_journal
  for select to authenticated using (public.is_admin());

drop policy if exists "validation_journal_admin_insert" on public.validation_journal;
create policy "validation_journal_admin_insert" on public.validation_journal
  for insert to authenticated with check (public.is_admin());
