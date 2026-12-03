-- =====================================================================
-- Sécurité CEN Corse — à exécuter UNE FOIS dans Supabase :
--   Dashboard > SQL Editor > New query > coller ce fichier > Run
--
-- 1. Ferme l'accès public (rôle anon, sans connexion) aux observations et
--    aux sites. Avant ce script, n'importe qui disposant de la clé publique
--    (présente dans l'app et sur la page de validation) pouvait LIRE,
--    MODIFIER et SUPPRIMER toutes les observations, coordonnées GPS
--    d'espèces protégées comprises.
-- 2. Donne aux comptes admin / super_admin (table profiles.role) l'accès à
--    toutes les données : c'est ce qu'utilise désormais la page validation-web
--    (connexion obligatoire au lieu du code partagé).
-- 3. Empêche un utilisateur de se donner lui-même le rôle admin.
-- 4. Ajoute la fonction delete_my_account() appelée par le bouton
--    « Supprimer mon compte » de l'app (exigence Apple 5.1.1(v)).
--
-- Le script est idempotent : il peut être relancé sans risque.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Fonction utilitaire : l'utilisateur connecté est-il admin ?
--    SECURITY DEFINER pour lire profiles sans dépendre de ses RLS.
-- ---------------------------------------------------------------------
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and p.role in ('admin', 'super_admin')
  );
$$;

revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- ---------------------------------------------------------------------
-- 2. Observations et sites : plus aucun accès anonyme
-- ---------------------------------------------------------------------
alter table if exists public.observations enable row level security;
alter table if exists public.observation_sites enable row level security;

drop policy if exists "anon_select_observations" on public.observations;
drop policy if exists "anon_update_observations" on public.observations;
drop policy if exists "anon_delete_observations" on public.observations;
drop policy if exists "anon_select_observation_sites" on public.observation_sites;
drop policy if exists "anon_update_observation_sites" on public.observation_sites;
drop policy if exists "anon_delete_observation_sites" on public.observation_sites;

-- Les politiques « *_own » (chaque utilisateur gère ses propres lignes)
-- restent celles de 20260430144500_fix_observations_delete_policies.sql.

-- Admins : lecture / validation / suppression de toutes les données
drop policy if exists "observations_admin_select" on public.observations;
create policy "observations_admin_select" on public.observations
  for select to authenticated using (public.is_admin());

drop policy if exists "observations_admin_update" on public.observations;
create policy "observations_admin_update" on public.observations
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "observations_admin_delete" on public.observations;
create policy "observations_admin_delete" on public.observations
  for delete to authenticated using (public.is_admin());

drop policy if exists "observation_sites_admin_select" on public.observation_sites;
create policy "observation_sites_admin_select" on public.observation_sites
  for select to authenticated using (public.is_admin());

drop policy if exists "observation_sites_admin_update" on public.observation_sites;
create policy "observation_sites_admin_update" on public.observation_sites
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "observation_sites_admin_delete" on public.observation_sites;
create policy "observation_sites_admin_delete" on public.observation_sites
  for delete to authenticated using (public.is_admin());

-- ---------------------------------------------------------------------
-- 3. profiles.role : pas d'auto-promotion
--    - à l'INSERT depuis l'app, le rôle est forcé à 'visitor' ;
--    - à l'UPDATE, seul un super_admin peut changer un rôle.
--    Les opérations faites par le système (postgres / service_role,
--    ex. trigger de création de profil, dashboard) ne sont pas bloquées.
-- ---------------------------------------------------------------------
create or replace function public.protect_profile_role()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  jwt_role text := coalesce(nullif(current_setting('request.jwt.claim.role', true), ''),
                            (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'));
begin
  -- Appels hors API (SQL Editor, triggers système) ou avec la clé service_role : autorisés.
  if jwt_role is null or jwt_role = 'service_role' then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.role := 'visitor';
    return new;
  end if;

  if new.role is distinct from old.role then
    if not exists (
      select 1 from public.profiles p where p.id = auth.uid() and p.role = 'super_admin'
    ) then
      raise exception 'Modification du rôle non autorisée';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists protect_profile_role on public.profiles;
create trigger protect_profile_role
  before insert or update on public.profiles
  for each row execute function public.protect_profile_role();

-- ---------------------------------------------------------------------
-- 4. Suppression de compte depuis l'app
--    Supprime les données liées à l'utilisateur connecté, son profil,
--    puis le compte d'authentification. Les fichiers photo sont supprimés
--    par l'app juste avant l'appel (API Storage).
-- ---------------------------------------------------------------------
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  uid uuid := auth.uid();
  r record;
begin
  if uid is null then
    raise exception 'Non authentifié';
  end if;

  -- Tables de l'app qui référencent l'utilisateur (seulement si la colonne existe).
  for r in
    select c.table_name, c.column_name
    from information_schema.columns c
    where c.table_schema = 'public'
      and c.table_name in ('observations', 'observation_sites', 'activity_interests', 'votes')
      and c.column_name in ('user_id', 'voter_id')
  loop
    execute format('delete from public.%I where %I = $1', r.table_name, r.column_name) using uid;
  end loop;

  delete from public.profiles where id = uid;
  delete from auth.users where id = uid;
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
