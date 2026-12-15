-- L'organisation d'un espace : des régions, des équipes rattachées à une région (ou à toute la BU), chaque membre dans une équipe.
-- Qui gère quoi :
--   la direction BU (administrateur ou directeur BU) : tout l'espace ;
--   un directeur régional : les équipes de ses régions, leurs membres et ceux qui n'ont pas encore d'équipe ;
--   un manager : son équipe, ses membres de terrain, de VAD et d'appel, et ceux qui n'ont pas encore d'équipe.
-- Les objets d'encadrement (campagnes, objectifs, territoires, réglages, vues partagées) portent l'équipe qu'ils concernent
-- (« equipe » dans leurs données, rien pour toute la BU) : seul qui gère cette équipe peut les écrire.

create table if not exists public.regions (
  id uuid primary key default gen_random_uuid(),
  espace uuid not null references public.espaces (id) on delete cascade,
  nom text not null check (char_length(btrim(nom)) between 1 and 60),
  cree_le timestamptz not null default now()
);
create index if not exists regions_espace on public.regions (espace);

create table if not exists public.equipes (
  id uuid primary key default gen_random_uuid(),
  espace uuid not null references public.espaces (id) on delete cascade,
  region uuid references public.regions (id) on delete set null,
  nom text not null check (char_length(btrim(nom)) between 1 and 60),
  cree_le timestamptz not null default now()
);
create index if not exists equipes_espace on public.equipes (espace);
create index if not exists equipes_region on public.equipes (region);

alter table public.membres
  add column if not exists equipe uuid references public.equipes (id) on delete set null,
  add column if not exists regions uuid[] not null default '{}';
create index if not exists membres_equipe on public.membres (equipe);

alter table public.regions enable row level security;
alter table public.equipes enable row level security;
revoke all on public.regions, public.equipes from anon, authenticated;

create or replace function public.uuid_ou_nul(t text) returns uuid
language sql immutable set search_path = '' as $$
  select case when t ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then t::uuid end
$$;

-- Le niveau d'encadrement : « bu », « region », « equipe » (les managers), ou rien.
create or replace function public.niveau_membre(p_role text, p_poste text) returns text
language sql immutable set search_path = '' as $$
  select case when p_role = 'admin' or p_poste = 'directeur_bu' then 'bu'
              when p_poste = 'directeur_regional' then 'region'
              when p_poste in ('manager_commercial', 'manager_vad', 'manager_tmk') then 'equipe'
              else '' end
$$;

create or replace function public.niveau_de(p_espace uuid, p_utilisateur uuid) returns text
language sql stable security definer set search_path = '' as $$
  select public.niveau_membre(m.role, m.poste) from public.membres m where m.espace = p_espace and m.utilisateur = p_utilisateur
$$;

-- Gérer une équipe (p_equipe nul : toute la BU).
create or replace function public.gere_equipe(p_espace uuid, p_utilisateur uuid, p_equipe uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.membres m where m.espace = p_espace and m.utilisateur = p_utilisateur and (
    public.niveau_membre(m.role, m.poste) = 'bu'
    or (p_equipe is not null and public.niveau_membre(m.role, m.poste) = 'region'
        and exists (select 1 from public.equipes e where e.id = p_equipe and e.espace = p_espace and e.region = any (m.regions)))
    or (p_equipe is not null and public.niveau_membre(m.role, m.poste) = 'equipe' and m.equipe = p_equipe)))
$$;

-- Gérer un membre (son poste, son équipe).
create or replace function public.gere_membre(p_espace uuid, p_acteur uuid, p_cible uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_acteur is distinct from p_cible and exists (
    select 1 from public.membres a join public.membres c on c.espace = a.espace and c.utilisateur = p_cible
    where a.espace = p_espace and a.utilisateur = p_acteur and (
      public.niveau_membre(a.role, a.poste) = 'bu'
      or (public.niveau_membre(a.role, a.poste) = 'region' and public.niveau_membre(c.role, c.poste) not in ('bu', 'region')
          and (c.equipe is null or exists (select 1 from public.equipes e where e.id = c.equipe and e.region = any (a.regions))))
      or (public.niveau_membre(a.role, a.poste) = 'equipe' and public.niveau_membre(c.role, c.poste) = ''
          and (c.equipe is null or c.equipe = a.equipe))))
$$;

-- Un poste : la direction BU attribue tout ; un directeur régional attribue les postes de managers, d'IC et d'appel dans
-- ses régions ; un manager, les postes d'IC et d'appel dans son équipe. Une demande en attente est close par l'attribution.
create or replace function public.changer_poste(p_espace uuid, p_utilisateur uuid, p_poste text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_niveau text := public.niveau_de(p_espace, (select auth.uid()));
begin
  if p_poste is not null and not public.poste_connu(p_poste) then raise exception 'Poste inconnu' using errcode = '22023'; end if;
  if not exists (select 1 from public.membres where espace = p_espace and utilisateur = p_utilisateur) then
    raise exception 'Ce membre ne fait pas partie de l''espace' using errcode = 'P0002';
  end if;
  if v_niveau is distinct from 'bu' and (
       not public.gere_membre(p_espace, v_uid, p_utilisateur)
       or (v_niveau = 'region' and p_poste in ('directeur_bu', 'directeur_regional'))
       or (v_niveau = 'equipe' and public.poste_gerant(p_poste))) then
    raise exception 'Ce poste ne se règle pas à votre niveau' using errcode = '42501';
  end if;
  update public.membres set poste = p_poste, poste_demande = null where espace = p_espace and utilisateur = p_utilisateur;
  perform public.signaler_membre(p_espace, p_utilisateur);
end
$$;

-- Placer un membre dans une équipe (ou l'en sortir).
create or replace function public.placer_membre(p_espace uuid, p_utilisateur uuid, p_equipe uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid());
begin
  if p_equipe is not null and not exists (select 1 from public.equipes where id = p_equipe and espace = p_espace) then
    raise exception 'Équipe inconnue' using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.membres where espace = p_espace and utilisateur = p_utilisateur) then
    raise exception 'Ce membre ne fait pas partie de l''espace' using errcode = 'P0002';
  end if;
  if public.niveau_de(p_espace, v_uid) is distinct from 'bu' and (
       not public.gere_membre(p_espace, v_uid, p_utilisateur)
       or (p_equipe is not null and not public.gere_equipe(p_espace, v_uid, p_equipe))) then
    raise exception 'Ce membre ne se place pas à votre niveau' using errcode = '42501';
  end if;
  update public.membres set equipe = p_equipe where espace = p_espace and utilisateur = p_utilisateur;
  perform public.signaler_membre(p_espace, p_utilisateur);
end
$$;

-- Rejoindre une équipe par son lien d'invitation : seulement sans équipe, et sans poste d'encadrement.
create or replace function public.choisir_mon_equipe(p_espace uuid, p_equipe uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid());
begin
  if not exists (select 1 from public.equipes where id = p_equipe and espace = p_espace) then
    raise exception 'Équipe inconnue' using errcode = 'P0002';
  end if;
  update public.membres set equipe = p_equipe
  where espace = p_espace and utilisateur = v_uid and equipe is null and public.niveau_membre(role, poste) = '';
  if not found then raise exception 'Votre équipe se change avec votre encadrement' using errcode = '42501'; end if;
  perform public.signaler_membre(p_espace, v_uid);
end
$$;

create or replace function public.creer_region(p_espace uuid, p_nom text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if public.niveau_de(p_espace, (select auth.uid())) is distinct from 'bu' then
    raise exception 'Les régions se règlent avec la direction BU' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_nom, ''))) not between 1 and 60 then raise exception 'Le nom doit faire entre 1 et 60 caractères' using errcode = '22023'; end if;
  if (select count(*) from public.regions where espace = p_espace) >= 50 then raise exception 'Cinquante régions au plus' using errcode = 'P0001'; end if;
  insert into public.regions (espace, nom) values (p_espace, btrim(p_nom)) returning id into v_id;
  perform public.signaler_membre(p_espace, (select auth.uid()));
  return v_id;
end
$$;

create or replace function public.modifier_region(p_espace uuid, p_region uuid, p_nom text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.niveau_de(p_espace, (select auth.uid())) is distinct from 'bu' then
    raise exception 'Les régions se règlent avec la direction BU' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_nom, ''))) not between 1 and 60 then raise exception 'Le nom doit faire entre 1 et 60 caractères' using errcode = '22023'; end if;
  update public.regions set nom = btrim(p_nom) where id = p_region and espace = p_espace;
  if not found then raise exception 'Région inconnue' using errcode = 'P0002'; end if;
  perform public.signaler_membre(p_espace, (select auth.uid()));
end
$$;

create or replace function public.supprimer_region(p_espace uuid, p_region uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.niveau_de(p_espace, (select auth.uid())) is distinct from 'bu' then
    raise exception 'Les régions se règlent avec la direction BU' using errcode = '42501';
  end if;
  update public.membres set regions = array_remove(regions, p_region) where espace = p_espace and p_region = any (regions);
  delete from public.regions where id = p_region and espace = p_espace;
  if not found then raise exception 'Région inconnue' using errcode = 'P0002'; end if;
  perform public.signaler_membre(p_espace, (select auth.uid()));
end
$$;

-- Les régions d'un directeur régional : réglées par la direction BU.
create or replace function public.regions_directeur(p_espace uuid, p_utilisateur uuid, p_regions uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.niveau_de(p_espace, (select auth.uid())) is distinct from 'bu' then
    raise exception 'Les régions se règlent avec la direction BU' using errcode = '42501';
  end if;
  if exists (select 1 from unnest(coalesce(p_regions, '{}')) r where not exists (select 1 from public.regions x where x.id = r and x.espace = p_espace)) then
    raise exception 'Région inconnue' using errcode = 'P0002';
  end if;
  update public.membres set regions = (select coalesce(array_agg(distinct r), '{}') from unnest(coalesce(p_regions, '{}')) r)
  where espace = p_espace and utilisateur = p_utilisateur;
  if not found then raise exception 'Ce membre ne fait pas partie de l''espace' using errcode = 'P0002'; end if;
  perform public.signaler_membre(p_espace, p_utilisateur);
end
$$;

-- Une équipe : la direction BU la crée où elle veut (ou pour toute la BU), un directeur régional dans ses régions.
create or replace function public.creer_equipe(p_espace uuid, p_nom text, p_region uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_niveau text := public.niveau_de(p_espace, (select auth.uid()));
  v_id uuid;
begin
  if char_length(btrim(coalesce(p_nom, ''))) not between 1 and 60 then raise exception 'Le nom doit faire entre 1 et 60 caractères' using errcode = '22023'; end if;
  if p_region is not null and not exists (select 1 from public.regions where id = p_region and espace = p_espace) then
    raise exception 'Région inconnue' using errcode = 'P0002';
  end if;
  if not (v_niveau = 'bu' or (v_niveau = 'region' and p_region is not null
          and exists (select 1 from public.membres where espace = p_espace and utilisateur = v_uid and p_region = any (regions)))) then
    raise exception 'Cette équipe ne se crée pas à votre niveau' using errcode = '42501';
  end if;
  if (select count(*) from public.equipes where espace = p_espace) >= 300 then raise exception 'Trois cents équipes au plus' using errcode = 'P0001'; end if;
  insert into public.equipes (espace, nom, region) values (p_espace, btrim(p_nom), p_region) returning id into v_id;
  perform public.signaler_membre(p_espace, v_uid);
  return v_id;
end
$$;

-- Renommer une équipe (qui la gère) ; la changer de région (direction BU, ou directeur régional entre ses régions).
create or replace function public.modifier_equipe(p_espace uuid, p_equipe uuid, p_nom text, p_region uuid, p_changer_region boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_niveau text := public.niveau_de(p_espace, (select auth.uid()));
begin
  if not public.gere_equipe(p_espace, v_uid, p_equipe) or not exists (select 1 from public.equipes where id = p_equipe and espace = p_espace) then
    raise exception 'Cette équipe ne se règle pas à votre niveau' using errcode = '42501';
  end if;
  if p_nom is not null then
    if char_length(btrim(p_nom)) not between 1 and 60 then raise exception 'Le nom doit faire entre 1 et 60 caractères' using errcode = '22023'; end if;
    update public.equipes set nom = btrim(p_nom) where id = p_equipe;
  end if;
  if coalesce(p_changer_region, false) then
    if p_region is not null and not exists (select 1 from public.regions where id = p_region and espace = p_espace) then
      raise exception 'Région inconnue' using errcode = 'P0002';
    end if;
    if not (v_niveau = 'bu' or (v_niveau = 'region' and p_region is not null
            and exists (select 1 from public.membres where espace = p_espace and utilisateur = v_uid and p_region = any (regions)))) then
      raise exception 'Cette région ne se choisit pas à votre niveau' using errcode = '42501';
    end if;
    update public.equipes set region = p_region where id = p_equipe;
  end if;
  perform public.signaler_membre(p_espace, v_uid);
end
$$;

create or replace function public.supprimer_equipe(p_espace uuid, p_equipe uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_niveau text := public.niveau_de(p_espace, (select auth.uid()));
begin
  if not (v_niveau = 'bu' or (v_niveau = 'region' and public.gere_equipe(p_espace, v_uid, p_equipe))) then
    raise exception 'Cette équipe ne se supprime pas à votre niveau' using errcode = '42501';
  end if;
  delete from public.equipes where id = p_equipe and espace = p_espace;
  if not found then raise exception 'Équipe inconnue' using errcode = 'P0002'; end if;
  perform public.signaler_membre(p_espace, v_uid);
end
$$;

-- Retirer un membre de l'espace : la direction BU, ou un directeur régional pour les membres de ses régions.
create or replace function public.retirer_membre(p_espace uuid, p_utilisateur uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid());
begin
  if p_utilisateur = v_uid then
    raise exception 'Pour partir vous-même, utilisez « Quitter l''espace »' using errcode = 'P0001';
  end if;
  if not (public.est_admin(p_espace, v_uid)
          or (public.niveau_de(p_espace, v_uid) in ('bu', 'region') and public.gere_membre(p_espace, v_uid, p_utilisateur))) then
    raise exception 'Seule la direction peut retirer ce membre de l''espace' using errcode = '42501';
  end if;
  if public.est_admin(p_espace, p_utilisateur) and (select count(*) from public.membres where espace = p_espace and role = 'admin') = 1 then
    raise exception 'L''espace doit garder au moins un administrateur' using errcode = 'P0001';
  end if;
  delete from public.membres where espace = p_espace and utilisateur = p_utilisateur;
end
$$;

-- Ce qu'un membre peut écrire parmi les objets d'encadrement.
create or replace function public.peut_ecrire(p_espace uuid, p_uid uuid, p_type text, p_cle text, p_donnees jsonb) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v_ancien jsonb;
begin
  if p_type not in ('campagne', 'equipe', 'liste', 'objectif', 'territoire', 'reglage', 'vue') then return true; end if;
  if p_type = 'liste' then return public.niveau_de(p_espace, p_uid) = 'bu'; end if;
  if p_type = 'equipe' then return coalesce(public.niveau_de(p_espace, p_uid), '') <> ''; end if;
  select o.donnees into v_ancien from public.objets o where o.espace = p_espace and o.type = p_type and o.cle = p_cle;
  -- Une vue personnelle : à son auteur, tant qu'elle reste personnelle.
  if p_type = 'vue' and left(p_cle, 37) = p_uid::text || ':' and coalesce(p_donnees ->> 'portee', 'moi') = 'moi'
     and (v_ancien is null or coalesce(v_ancien ->> 'portee', 'moi') = 'moi') then
    return true;
  end if;
  if v_ancien is not null and not public.gere_equipe(p_espace, p_uid, public.uuid_ou_nul(v_ancien ->> 'equipe')) then return false; end if;
  if v_ancien is null or p_donnees ? 'equipe' then
    return public.gere_equipe(p_espace, p_uid, public.uuid_ou_nul(p_donnees ->> 'equipe'));
  end if;
  return true;
end
$$;

create or replace function public.envoyer(p_espace uuid, p_objets jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_plafond bigint := public.maintenant_ms() + 60000;
  v_n integer := 0;
  v_refus integer := 0;
  o jsonb;
begin
  if v_uid is null or not exists (select 1 from public.membres m where m.espace = p_espace and m.utilisateur = v_uid) then
    raise exception 'Accès refusé à cet espace' using errcode = '42501';
  end if;
  if jsonb_typeof(p_objets) is distinct from 'array' or jsonb_array_length(p_objets) > 1000 then
    raise exception 'Lot invalide' using errcode = '22023';
  end if;
  for o in select value from jsonb_array_elements(p_objets) loop
    if jsonb_typeof(o -> 'donnees') is distinct from 'object' or jsonb_typeof(o -> 'temps') is distinct from 'object'
       or octet_length(o::text) > 1500000 then
      raise exception 'Objet invalide' using errcode = '22023';
    end if;
    if not public.peut_ecrire(p_espace, v_uid, o ->> 'type', o ->> 'cle', o -> 'donnees') then
      v_refus := v_refus + 1;
      continue;
    end if;
    insert into public.objets as t (espace, type, cle, donnees, temps, par)
    values (p_espace, o ->> 'type', o ->> 'cle', o -> 'donnees', public.borner_temps(o -> 'temps', v_plafond), v_uid)
    on conflict (espace, type, cle) do update set
      donnees = public.fusionner_champs(t.donnees, t.temps, excluded.donnees, excluded.temps),
      temps = public.fusionner_temps(t.temps, excluded.temps),
      par = excluded.par,
      tx = pg_current_xact_id(),
      n = nextval('public.objets_n'),
      maj = now();
    v_n := v_n + 1;
  end loop;
  update public.membres set vu_le = now() where espace = p_espace and utilisateur = v_uid;
  if v_n > 0 then
    insert into public.signaux (espace, recu, par, nombre) values (p_espace, now(), v_uid, v_n)
    on conflict (espace) do update set recu = excluded.recu, par = excluded.par, nombre = excluded.nombre;
  end if;
  return jsonb_build_object('n', v_n, 'refuses', v_refus, 'maintenant', public.maintenant_ms());
end
$$;

-- L'espace : son nom, mon rôle, mon poste, mon équipe et mes régions, le code d'invitation (pour l'encadrement),
-- les membres, les régions et les équipes.
create or replace function public.infos_espace(p_espace uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', e.id, 'nom', e.nom, 'role', m.role, 'nom_membre', m.nom, 'poste', m.poste, 'poste_demande', m.poste_demande,
    'equipe', m.equipe, 'regions', to_jsonb(m.regions),
    'code', case when m.role = 'admin' or public.poste_gerant(m.poste) then e.code end,
    'cree_le', e.cree_le,
    'membres', coalesce((select jsonb_agg(jsonb_build_object('id', x.utilisateur, 'nom', x.nom, 'email', x.email, 'role', x.role,
        'poste', x.poste, 'poste_demande', x.poste_demande, 'equipe', x.equipe, 'regions', to_jsonb(x.regions),
        'vu_le', x.vu_le, 'rejoint_le', x.rejoint_le) order by x.nom)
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

revoke execute on function public.uuid_ou_nul(text), public.niveau_membre(text, text), public.niveau_de(uuid, uuid), public.gere_equipe(uuid, uuid, uuid),
  public.gere_membre(uuid, uuid, uuid), public.peut_ecrire(uuid, uuid, text, text, jsonb),
  public.placer_membre(uuid, uuid, uuid), public.choisir_mon_equipe(uuid, uuid), public.creer_region(uuid, text), public.modifier_region(uuid, uuid, text),
  public.supprimer_region(uuid, uuid), public.regions_directeur(uuid, uuid, uuid[]), public.creer_equipe(uuid, text, uuid),
  public.modifier_equipe(uuid, uuid, text, uuid, boolean), public.supprimer_equipe(uuid, uuid) from public, anon, authenticated;
grant execute on function public.placer_membre(uuid, uuid, uuid), public.choisir_mon_equipe(uuid, uuid), public.creer_region(uuid, text),
  public.modifier_region(uuid, uuid, text), public.supprimer_region(uuid, uuid), public.regions_directeur(uuid, uuid, uuid[]),
  public.creer_equipe(uuid, text, uuid), public.modifier_equipe(uuid, uuid, text, uuid, boolean), public.supprimer_equipe(uuid, uuid) to authenticated;
grant execute on function public.uuid_ou_nul(text), public.niveau_membre(text, text), public.niveau_de(uuid, uuid), public.gere_equipe(uuid, uuid, uuid),
  public.gere_membre(uuid, uuid, uuid), public.peut_ecrire(uuid, uuid, text, text, jsonb),
  public.placer_membre(uuid, uuid, uuid), public.choisir_mon_equipe(uuid, uuid), public.creer_region(uuid, text), public.modifier_region(uuid, uuid, text),
  public.supprimer_region(uuid, uuid), public.regions_directeur(uuid, uuid, uuid[]), public.creer_equipe(uuid, text, uuid),
  public.modifier_equipe(uuid, uuid, text, uuid, boolean), public.supprimer_equipe(uuid, uuid) to service_role;
