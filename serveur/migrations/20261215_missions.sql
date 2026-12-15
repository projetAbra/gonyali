-- Gonyali : plusieurs missions pour une même personne.
-- Un directeur BU peut aussi être directeur régional de deux régions et manager de deux équipes ; un manager peut
-- avoir deux équipes. Le poste reste le titre principal ; les régions dirigées et les équipes managées s'y ajoutent.
-- Ce qu'une personne gère est la réunion de tout cela, et le serveur applique la même règle que l'application.

alter table public.membres add column if not exists equipes_gerees uuid[] not null default '{}';

-- Le niveau d'une personne avec ses missions : la direction BU, sinon directeur régional (poste ou régions confiées),
-- sinon manager (poste ou équipes confiées), sinon rien.
create or replace function public.niveau_missions(p_role text, p_poste text, p_regions uuid[], p_equipes uuid[]) returns text
language sql immutable set search_path = '' as $$
  select case when public.niveau_membre(p_role, p_poste) = 'bu' then 'bu'
              when public.niveau_membre(p_role, p_poste) = 'region' or coalesce(cardinality(p_regions), 0) > 0 then 'region'
              when public.niveau_membre(p_role, p_poste) = 'equipe' or coalesce(cardinality(p_equipes), 0) > 0 then 'equipe'
              else '' end
$$;

create or replace function public.niveau_de(p_espace uuid, p_utilisateur uuid) returns text
language sql stable security definer set search_path = '' as $$
  select public.niveau_missions(m.role, m.poste, m.regions, m.equipes_gerees) from public.membres m where m.espace = p_espace and m.utilisateur = p_utilisateur
$$;

create or replace function public.est_gerant(p_espace uuid, p_utilisateur uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.niveau_de(p_espace, p_utilisateur), '') <> ''
$$;

-- Gérer une équipe (p_equipe nul : toute la BU) : la direction BU, qui dirige sa région, qui la manage.
create or replace function public.gere_equipe(p_espace uuid, p_utilisateur uuid, p_equipe uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.membres m where m.espace = p_espace and m.utilisateur = p_utilisateur and (
    public.niveau_membre(m.role, m.poste) = 'bu'
    or (p_equipe is not null and exists (select 1 from public.equipes e where e.id = p_equipe and e.espace = p_espace and e.region = any (m.regions)))
    or (p_equipe is not null and p_equipe = any (m.equipes_gerees))
    or (p_equipe is not null and public.niveau_membre(m.role, m.poste) = 'equipe' and m.equipe = p_equipe)))
$$;

-- Gérer un membre (son poste, son équipe) : la direction BU tout le monde ; un directeur régional ceux qui ne dirigent
-- rien au-dessus d'une équipe, dans ses équipes ou sans équipe ; un manager les IC et les téléprospecteurs de ses équipes.
create or replace function public.gere_membre(p_espace uuid, p_acteur uuid, p_cible uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_acteur is distinct from p_cible and exists (
    select 1 from public.membres a join public.membres c on c.espace = a.espace and c.utilisateur = p_cible
    where a.espace = p_espace and a.utilisateur = p_acteur and (
      public.niveau_membre(a.role, a.poste) = 'bu'
      or (public.niveau_missions(a.role, a.poste, a.regions, a.equipes_gerees) = 'region'
          and public.niveau_missions(c.role, c.poste, c.regions, c.equipes_gerees) not in ('bu', 'region')
          and (c.equipe is null or public.gere_equipe(p_espace, p_acteur, c.equipe)))
      or (public.niveau_missions(a.role, a.poste, a.regions, a.equipes_gerees) = 'equipe'
          and public.niveau_missions(c.role, c.poste, c.regions, c.equipes_gerees) = ''
          and (c.equipe is null or public.gere_equipe(p_espace, p_acteur, c.equipe)))))
$$;

-- Les équipes qu'une personne manage, en plus de la sienne : la direction BU les confie toutes ; un directeur régional
-- celles de ses régions, à ceux qu'il gère ou à lui-même. Un manager ne confie pas de mission de manager.
create or replace function public.equipes_manager(p_espace uuid, p_utilisateur uuid, p_equipes uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_niveau text := public.niveau_de(p_espace, (select auth.uid()));
  v_avant uuid[];
  v_apres uuid[] := (select coalesce(array_agg(distinct e), '{}') from unnest(coalesce(p_equipes, '{}')) e);
begin
  select coalesce(m.equipes_gerees, '{}') into v_avant from public.membres m where m.espace = p_espace and m.utilisateur = p_utilisateur;
  if not found then raise exception 'Ce membre ne fait pas partie de l''espace' using errcode = 'P0002'; end if;
  if exists (select 1 from unnest(v_apres) e where not exists (select 1 from public.equipes x where x.id = e and x.espace = p_espace)) then
    raise exception 'Équipe inconnue' using errcode = 'P0002';
  end if;
  if v_niveau is distinct from 'bu' and (
       v_niveau is distinct from 'region'
       or (p_utilisateur <> v_uid and not public.gere_membre(p_espace, v_uid, p_utilisateur))
       or exists (select 1 from ((select unnest(v_apres) except select unnest(v_avant)) union (select unnest(v_avant) except select unnest(v_apres))) d(e)
                  where not public.gere_equipe(p_espace, v_uid, d.e))) then
    raise exception 'Cette mission ne se confie pas à votre niveau' using errcode = '42501';
  end if;
  update public.membres set equipes_gerees = v_apres where espace = p_espace and utilisateur = p_utilisateur;
  perform public.signaler_membre(p_espace, p_utilisateur);
end
$$;

-- Une équipe supprimée sort des missions de ceux qui la manageaient.
create or replace function public.supprimer_equipe(p_espace uuid, p_equipe uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_niveau text := public.niveau_de(p_espace, (select auth.uid()));
begin
  if not (v_niveau = 'bu' or (v_niveau = 'region' and public.gere_equipe(p_espace, v_uid, p_equipe))) then
    raise exception 'Cette équipe ne se supprime pas à votre niveau' using errcode = '42501';
  end if;
  update public.membres set equipes_gerees = array_remove(equipes_gerees, p_equipe) where espace = p_espace and p_equipe = any (equipes_gerees);
  delete from public.equipes where id = p_equipe and espace = p_espace;
  if not found then raise exception 'Équipe inconnue' using errcode = 'P0002'; end if;
  perform public.signaler_membre(p_espace, v_uid);
end
$$;

-- Ce que l'application lit : les missions de chacun, et le code d'invitation pour toute personne qui encadre.
create or replace function public.infos_espace(p_espace uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', e.id, 'nom', e.nom, 'role', m.role, 'nom_membre', m.nom, 'poste', m.poste, 'poste_demande', m.poste_demande,
    'equipe', m.equipe, 'regions', to_jsonb(m.regions), 'equipes_gerees', to_jsonb(m.equipes_gerees),
    'code', case when public.niveau_missions(m.role, m.poste, m.regions, m.equipes_gerees) <> '' then e.code end,
    'cree_le', e.cree_le,
    'membres', coalesce((select jsonb_agg(jsonb_build_object('id', x.utilisateur, 'nom', x.nom, 'email', x.email, 'role', x.role,
        'poste', x.poste, 'poste_demande', x.poste_demande, 'equipe', x.equipe, 'regions', to_jsonb(x.regions),
        'equipes_gerees', to_jsonb(x.equipes_gerees), 'vu_le', x.vu_le, 'rejoint_le', x.rejoint_le) order by x.nom)
      from public.membres x where x.espace = e.id), '[]'::jsonb),
    'org_regions', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'nom', r.nom) order by r.nom)
      from public.regions r where r.espace = e.id), '[]'::jsonb),
    'org_equipes', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'nom', q.nom, 'region', q.region) order by q.nom)
      from public.equipes q where q.espace = e.id), '[]'::jsonb),
    'maintenant', public.maintenant_ms())
  from public.espaces e
  join public.membres m on m.espace = e.id and m.utilisateur = (select auth.uid())
  where e.id = p_espace
$$;

revoke execute on function public.niveau_missions(text, text, uuid[], uuid[]), public.equipes_manager(uuid, uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.equipes_manager(uuid, uuid, uuid[]) to authenticated;
grant execute on function public.niveau_missions(text, text, uuid[], uuid[]), public.equipes_manager(uuid, uuid, uuid[]) to service_role;
