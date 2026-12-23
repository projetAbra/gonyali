-- Gonyali by Serhat : l'espace partagé d'une équipe (base Supabase, Postgres 17).
-- Chaque équipe a son espace. Ses membres y envoient leurs actions (appels, statuts, notes, qualifications,
-- coordonnées trouvées, campagnes, rendez-vous, équipe) et reçoivent celles des autres.
-- Chaque champ d'un objet garde la valeur la plus récente : deux personnes qui changent deux champs différents
-- de la même fiche gardent toutes les deux leur modification.
-- Un membre ne lit jamais l'espace d'une autre équipe. Les écritures passent toutes par des fonctions qui
-- vérifient l'appartenance à l'espace ; aucune table n'est modifiable directement depuis l'application.

-- ---------------------------------------------------------------------------------------------------------
-- Les tables
-- ---------------------------------------------------------------------------------------------------------
create table public.espaces (
  id uuid primary key default gen_random_uuid(),
  nom text not null check (char_length(btrim(nom)) between 1 and 80),
  code text not null unique check (code ~ '^[A-Z2-9]{12}$'),
  cree_par uuid references auth.users (id) on delete set null,
  cree_le timestamptz not null default now()
);
create index espaces_cree_par on public.espaces (cree_par);

-- Les régions et les équipes de l'espace : la direction BU gère tout, un directeur régional ses régions, un manager son équipe.
create table public.regions (
  id uuid primary key default gen_random_uuid(),
  espace uuid not null references public.espaces (id) on delete cascade,
  nom text not null check (char_length(btrim(nom)) between 1 and 60),
  cree_le timestamptz not null default now()
);
create index regions_espace on public.regions (espace);

create table public.equipes (
  id uuid primary key default gen_random_uuid(),
  espace uuid not null references public.espaces (id) on delete cascade,
  region uuid references public.regions (id) on delete set null,
  nom text not null check (char_length(btrim(nom)) between 1 and 60),
  cree_le timestamptz not null default now()
);
create index equipes_espace on public.equipes (espace);
create index equipes_region on public.equipes (region);

create table public.membres (
  espace uuid not null references public.espaces (id) on delete cascade,
  utilisateur uuid not null references auth.users (id) on delete cascade,
  nom text not null check (char_length(btrim(nom)) between 1 and 60),
  email text,
  role text not null default 'membre' check (role in ('admin', 'membre')),
  poste text check (poste in ('directeur_bu', 'directeur_regional', 'manager_commercial', 'ic_terrain',
    'manager_vad', 'ic_vad', 'manager_tmk', 'teleprospecteur')),
  poste_demande text check (poste_demande in ('directeur_bu', 'directeur_regional', 'manager_commercial', 'ic_terrain',
    'manager_vad', 'ic_vad', 'manager_tmk', 'teleprospecteur')),
  equipe uuid references public.equipes (id) on delete set null,
  regions uuid[] not null default '{}',
  equipes_gerees uuid[] not null default '{}',
  rejoint_le timestamptz not null default now(),
  vu_le timestamptz,
  primary key (espace, utilisateur)
);
create index membres_utilisateur on public.membres (utilisateur);
create index membres_equipe on public.membres (equipe);

-- Les objets partagés : un prospect, son état, un appel, une campagne, un rendez-vous, un commercial, un verrou…
-- « donnees » porte les champs, « temps » l'heure (en millisecondes) de la dernière modification de chaque champ.
-- « tx » et « n » rangent les modifications dans l'ordre où elles sont devenues visibles, pour que chaque appareil
-- reçoive tout, une seule fois, même quand deux envois se croisent.
create sequence public.objets_n;
create table public.objets (
  espace uuid not null references public.espaces (id) on delete cascade,
  type text not null check (type ~ '^[a-z_]{2,24}$'),
  cle text not null check (char_length(cle) between 1 and 200),
  donnees jsonb not null default '{}'::jsonb,
  temps jsonb not null default '{}'::jsonb,
  par uuid,
  tx xid8 not null default pg_current_xact_id(),
  n bigint not null default nextval('public.objets_n'),
  maj timestamptz not null default now(),
  primary key (espace, type, cle)
);
create index objets_tirage on public.objets (espace, tx, n);

-- Un signal par espace : il change à chaque envoi. Les appareils connectés en direct le suivent et viennent chercher
-- les nouveautés : une seule notification par envoi, même pour un import de plusieurs milliers de prospects.
create table public.signaux (
  espace uuid primary key references public.espaces (id) on delete cascade,
  recu timestamptz not null default now(),
  par uuid,
  nombre integer not null default 0
);

-- Les tentatives de création et d'accès : de quoi freiner les essais répétés de codes d'invitation.
create table public.tentatives (
  id bigint generated always as identity primary key,
  origine text not null,
  action text not null,
  reussie boolean not null default false,
  le timestamptz not null default now()
);
create index tentatives_recherche on public.tentatives (origine, action, le);

-- ---------------------------------------------------------------------------------------------------------
-- La sécurité : lecture réservée aux membres, aucune écriture directe
-- ---------------------------------------------------------------------------------------------------------
alter table public.espaces enable row level security;
alter table public.membres enable row level security;
alter table public.objets enable row level security;
alter table public.signaux enable row level security;
alter table public.tentatives enable row level security;
alter table public.regions enable row level security;
alter table public.equipes enable row level security;

revoke all on public.espaces, public.membres, public.objets, public.signaux, public.tentatives, public.regions, public.equipes from anon, authenticated;
revoke all on sequence public.objets_n from anon, authenticated;

create or replace function public.mes_espaces() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.espace from public.membres m where m.utilisateur = (select auth.uid())
$$;

-- Seuls les signaux se lisent directement (pour le suivi en direct) ; tout le reste passe par les fonctions.
grant select on public.signaux to authenticated;
create policy "Les membres suivent le signal de leur espace" on public.signaux
  for select to authenticated using (espace in (select public.mes_espaces()));

alter publication supabase_realtime add table public.signaux;

-- ---------------------------------------------------------------------------------------------------------
-- La fusion champ par champ
-- ---------------------------------------------------------------------------------------------------------
create or replace function public.ms(j jsonb) returns bigint
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(j) = 'number' then floor((j #>> '{}')::numeric)::bigint else 0 end
$$;

create or replace function public.objet_ou_vide(j jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(j) = 'object' then j else '{}'::jsonb end
$$;

-- Les champs reçus remplacent les champs connus quand ils sont au moins aussi récents.
create or replace function public.fusionner_champs(od jsonb, ot jsonb, nd jsonb, nt jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select public.objet_ou_vide(od) || coalesce((
    select jsonb_object_agg(k, coalesce(public.objet_ou_vide(nd) -> k, 'null'::jsonb))
    from jsonb_object_keys(public.objet_ou_vide(nt)) as k
    where public.ms(public.objet_ou_vide(nt) -> k) >= public.ms(public.objet_ou_vide(ot) -> k)
  ), '{}'::jsonb)
$$;

create or replace function public.fusionner_temps(ot jsonb, nt jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select public.objet_ou_vide(ot) || coalesce((
    select jsonb_object_agg(k, public.objet_ou_vide(nt) -> k)
    from jsonb_object_keys(public.objet_ou_vide(nt)) as k
    where public.ms(public.objet_ou_vide(nt) -> k) >= public.ms(public.objet_ou_vide(ot) -> k)
  ), '{}'::jsonb)
$$;

-- Une horloge d'appareil très en avance ne doit pas gagner toutes les fusions : on plafonne à une minute après le serveur.
create or replace function public.borner_temps(t jsonb, plafond bigint) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_object_agg(k, to_jsonb(least(public.ms(public.objet_ou_vide(t) -> k), plafond))), '{}'::jsonb)
  from jsonb_object_keys(public.objet_ou_vide(t)) as k
$$;

create or replace function public.maintenant_ms() returns bigint
language sql volatile set search_path = '' as $$
  select floor(extract(epoch from clock_timestamp()) * 1000)::bigint
$$;

create or replace function public.code_aleatoire() returns text
language plpgsql volatile set search_path = '' as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  octets bytea := extensions.gen_random_bytes(12);
  res text := '';
begin
  for i in 0..11 loop
    res := res || substr(alphabet, (get_byte(octets, i) % 32) + 1, 1);
  end loop;
  return res;
end
$$;

-- Les postes : qui encadre (« gérant ») et qui appelle, vend ou prend les rendez-vous.
create or replace function public.poste_connu(p text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(p in ('directeur_bu', 'directeur_regional', 'manager_commercial', 'ic_terrain', 'manager_vad', 'ic_vad', 'manager_tmk', 'teleprospecteur'), false)
$$;

create or replace function public.poste_gerant(p text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(p in ('directeur_bu', 'directeur_regional', 'manager_commercial', 'manager_vad', 'manager_tmk'), false)
$$;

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

-- Gérer une équipe (p_equipe nul : toute la BU).
create or replace function public.gere_equipe(p_espace uuid, p_utilisateur uuid, p_equipe uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.membres m where m.espace = p_espace and m.utilisateur = p_utilisateur and (
    public.niveau_membre(m.role, m.poste) = 'bu'
    or (p_equipe is not null and exists (select 1 from public.equipes e where e.id = p_equipe and e.espace = p_espace and e.region = any (m.regions)))
    or (p_equipe is not null and p_equipe = any (m.equipes_gerees))
    or (p_equipe is not null and public.niveau_membre(m.role, m.poste) = 'equipe' and m.equipe = p_equipe)))
$$;

-- Gérer un membre (son poste, son équipe).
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

-- ---------------------------------------------------------------------------------------------------------
-- Ce que l'application appelle (membre connecté)
-- ---------------------------------------------------------------------------------------------------------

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

-- Envoyer des objets : [{ type, cle, donnees: { champ: valeur }, temps: { champ: millisecondes } }, …]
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

-- Recevoir ce qui a changé depuis le dernier objet reçu (curseur tx, n), dans l'ordre, par pages.
-- Seules les modifications terminées sont rendues : rien ne peut passer entre deux tirages.
create or replace function public.tirer(p_espace uuid, p_tx text default null, p_n bigint default 0, p_limite integer default 1000)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_horizon xid8 := pg_snapshot_xmin(pg_current_snapshot());
  v_tx xid8 := coalesce(nullif(p_tx, '')::xid8, '0'::xid8);
  v_res jsonb;
begin
  if v_uid is null or not exists (select 1 from public.membres m where m.espace = p_espace and m.utilisateur = v_uid) then
    raise exception 'Accès refusé à cet espace' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'objets', coalesce(jsonb_agg(jsonb_build_object('type', s.type, 'cle', s.cle, 'donnees', s.donnees, 'par', s.par,
      'tx', s.tx::text, 'n', s.n) order by s.tx, s.n), '[]'::jsonb),
    'maintenant', public.maintenant_ms())
  into v_res
  from (
    select o.type, o.cle, o.donnees, o.par, o.tx, o.n
    from public.objets o
    where o.espace = p_espace
      and (o.tx, o.n) > (v_tx, coalesce(p_n, 0))
      and o.tx < v_horizon
    order by o.tx, o.n
    limit least(greatest(coalesce(p_limite, 1000), 1), 2000)
  ) s;
  update public.membres set vu_le = now()
  where espace = p_espace and utilisateur = v_uid and (vu_le is null or vu_le < now() - interval '30 seconds');
  return v_res;
end
$$;

-- L'espace : son nom, mon rôle, le code d'invitation (pour les administrateurs), les membres et leur dernière présence.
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

create or replace function public.mes_espaces_liste() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'nom', e.nom, 'role', m.role, 'nom_membre', m.nom, 'poste', m.poste) order by e.nom), '[]'::jsonb)
  from public.membres m join public.espaces e on e.id = m.espace
  where m.utilisateur = (select auth.uid())
$$;

create or replace function public.changer_mon_nom(p_espace uuid, p_nom text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if char_length(btrim(coalesce(p_nom, ''))) not between 1 and 60 then
    raise exception 'Le prénom doit faire entre 1 et 60 caractères' using errcode = '22023';
  end if;
  update public.membres set nom = btrim(p_nom) where espace = p_espace and utilisateur = (select auth.uid());
  if not found then raise exception 'Accès refusé à cet espace' using errcode = '42501'; end if;
end
$$;

create or replace function public.est_admin(p_espace uuid, p_utilisateur uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.membres where espace = p_espace and utilisateur = p_utilisateur and role = 'admin')
$$;

create or replace function public.verifier_admin(p_espace uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.est_admin(p_espace, (select auth.uid())) then
    raise exception 'Seul un administrateur de l''espace peut le faire' using errcode = '42501';
  end if;
end
$$;

-- Prévenir les appareils de l'équipe qu'un membre a changé (poste, rôle) : ils relisent la liste des membres.
create or replace function public.signaler_membre(p_espace uuid, p_utilisateur uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_ms bigint := public.maintenant_ms();
begin
  insert into public.objets as t (espace, type, cle, donnees, temps, par)
  values (p_espace, 'membre', p_utilisateur::text, jsonb_build_object('le', now()), jsonb_build_object('le', v_ms), (select auth.uid()))
  on conflict (espace, type, cle) do update set
    donnees = t.donnees || excluded.donnees, temps = t.temps || excluded.temps, par = excluded.par,
    tx = pg_current_xact_id(), n = nextval('public.objets_n'), maj = now();
  insert into public.signaux (espace, recu, par, nombre) values (p_espace, now(), (select auth.uid()), 1)
  on conflict (espace) do update set recu = excluded.recu, par = excluded.par, nombre = excluded.nombre;
end
$$;

-- Attribuer un poste. L'administrateur attribue tous les postes ; un gérant règle ceux de terrain, de VAD et d'appel
-- des membres qui n'encadrent pas. Une demande en attente est close par l'attribution.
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
  update public.membres set equipes_gerees = array_remove(equipes_gerees, p_equipe) where espace = p_espace and p_equipe = any (equipes_gerees);
  delete from public.equipes where id = p_equipe and espace = p_espace;
  if not found then raise exception 'Équipe inconnue' using errcode = 'P0002'; end if;
  perform public.signaler_membre(p_espace, v_uid);
end
$$;

-- Choisir son propre poste : un poste de terrain, de VAD ou d'appel s'applique tout de suite ;
-- un poste d'encadrement devient une demande que l'administrateur confirme. L'administrateur choisit librement.
create or replace function public.choisir_mon_poste(p_espace uuid, p_poste text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_actuel text;
  v_role text;
begin
  if not public.poste_connu(p_poste) then raise exception 'Poste inconnu' using errcode = '22023'; end if;
  select poste, role into v_actuel, v_role from public.membres where espace = p_espace and utilisateur = v_uid;
  if not found then raise exception 'Accès refusé à cet espace' using errcode = '42501'; end if;
  if v_role = 'admin' or (not public.poste_gerant(p_poste) and not public.poste_gerant(v_actuel)) then
    update public.membres set poste = p_poste, poste_demande = null where espace = p_espace and utilisateur = v_uid;
    perform public.signaler_membre(p_espace, v_uid);
    return 'attribue';
  end if;
  if not public.poste_gerant(p_poste) then
    raise exception 'Votre poste se change avec l''administrateur de l''espace' using errcode = '42501';
  end if;
  update public.membres set poste_demande = p_poste where espace = p_espace and utilisateur = v_uid;
  perform public.signaler_membre(p_espace, v_uid);
  return 'demande';
end
$$;

create or replace function public.quitter_espace(p_espace uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid());
begin
  if public.est_admin(p_espace, v_uid)
     and (select count(*) from public.membres where espace = p_espace and role = 'admin') = 1
     and (select count(*) from public.membres where espace = p_espace) > 1 then
    raise exception 'Nommez d''abord un autre administrateur' using errcode = 'P0001';
  end if;
  delete from public.membres where espace = p_espace and utilisateur = v_uid;
end
$$;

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

create or replace function public.changer_role(p_espace uuid, p_utilisateur uuid, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.verifier_admin(p_espace);
  if p_role not in ('admin', 'membre') then raise exception 'Rôle inconnu' using errcode = '22023'; end if;
  if p_role = 'membre' and public.est_admin(p_espace, p_utilisateur)
     and (select count(*) from public.membres where espace = p_espace and role = 'admin') = 1 then
    raise exception 'L''espace doit garder au moins un administrateur' using errcode = 'P0001';
  end if;
  update public.membres set role = p_role where espace = p_espace and utilisateur = p_utilisateur;
  perform public.signaler_membre(p_espace, p_utilisateur);
end
$$;

create or replace function public.nouveau_code(p_espace uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare v_code text;
begin
  perform public.verifier_admin(p_espace);
  loop
    v_code := public.code_aleatoire();
    exit when not exists (select 1 from public.espaces where code = v_code);
  end loop;
  update public.espaces set code = v_code where id = p_espace;
  return v_code;
end
$$;

create or replace function public.renommer_espace(p_espace uuid, p_nom text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.verifier_admin(p_espace);
  if char_length(btrim(coalesce(p_nom, ''))) not between 1 and 80 then
    raise exception 'Le nom doit faire entre 1 et 80 caractères' using errcode = '22023';
  end if;
  update public.espaces set nom = btrim(p_nom) where id = p_espace;
end
$$;

-- ---------------------------------------------------------------------------------------------------------
-- Ce que seule la fonction « compte » appelle (clé de service) : créer un espace, le rejoindre, freiner les abus
-- ---------------------------------------------------------------------------------------------------------
create or replace function public.creer_espace_pour(p_utilisateur uuid, p_nom_espace text, p_nom text, p_email text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_code text;
begin
  -- Gonyali est réservé à une équipe : l'espace existe, on n'y entre plus que sur invitation.
  lock table public.espaces in share row exclusive mode;
  if exists (select 1 from public.espaces) then
    raise exception 'La création d''espace est fermée. Demandez un lien d''invitation à votre responsable.' using errcode = 'P0001';
  end if;
  loop
    v_code := public.code_aleatoire();
    exit when not exists (select 1 from public.espaces where code = v_code);
  end loop;
  insert into public.espaces (nom, code, cree_par) values (btrim(p_nom_espace), v_code, p_utilisateur) returning id into v_id;
  insert into public.membres (espace, utilisateur, nom, email, role, poste, vu_le)
  values (v_id, p_utilisateur, btrim(p_nom), lower(btrim(p_email)), 'admin', 'directeur_bu', now());
  insert into public.signaux (espace) values (v_id);
  return jsonb_build_object('id', v_id, 'nom', btrim(p_nom_espace), 'code', v_code);
end
$$;

create or replace function public.espace_par_code(p_code text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', e.id, 'nom', e.nom)
  from public.espaces e
  where e.code = upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'))
$$;

create or replace function public.rejoindre_espace_pour(p_utilisateur uuid, p_espace uuid, p_nom text, p_email text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_deja boolean;
begin
  v_deja := exists (select 1 from public.membres where espace = p_espace and utilisateur = p_utilisateur);
  if not v_deja and (select count(*) from public.membres where espace = p_espace) >= 200 then
    raise exception 'Cet espace a atteint 200 membres.' using errcode = 'P0001';
  end if;
  insert into public.membres (espace, utilisateur, nom, email, role, vu_le)
  values (p_espace, p_utilisateur, btrim(p_nom), lower(btrim(p_email)), 'membre', now())
  on conflict (espace, utilisateur) do update set vu_le = now();
  return (select jsonb_build_object('id', e.id, 'nom', e.nom, 'deja', v_deja) from public.espaces e where e.id = p_espace);
end
$$;

create or replace function public.membre_de(p_espace uuid, p_utilisateur uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.membres where espace = p_espace and utilisateur = p_utilisateur)
$$;

create or replace function public.est_membre_quelque_part(p_utilisateur uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.membres where utilisateur = p_utilisateur)
$$;

-- L'appelant fait-il partie d'un espace ? La clé du coffre des créations récentes.
create or replace function public.suis_membre() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.membres where utilisateur = (select auth.uid()))
$$;

-- Un administrateur ne remet le mot de passe que d'un membre dont il administre tous les espaces.
create or replace function public.peut_reinitialiser(p_admin uuid, p_cible uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.membres where utilisateur = p_cible)
     and not exists (
       select 1 from public.membres c
       where c.utilisateur = p_cible
         and not exists (select 1 from public.membres a where a.espace = c.espace and a.utilisateur = p_admin and a.role = 'admin'))
$$;

create or replace function public.limite_atteinte(p_origine text, p_action text, p_max integer, p_minutes integer) returns boolean
language sql stable security definer set search_path = '' as $$
  select count(*) >= p_max from public.tentatives
  where origine = p_origine and action = p_action and le > now() - make_interval(mins => p_minutes)
$$;

create or replace function public.noter_tentative(p_origine text, p_action text, p_reussie boolean) returns void
language sql security definer set search_path = '' as $$
  delete from public.tentatives where le < now() - interval '2 days';
  insert into public.tentatives (origine, action, reussie) values (left(p_origine, 100), left(p_action, 40), p_reussie);
$$;

-- ---------------------------------------------------------------------------------------------------------
-- Qui peut appeler quoi
-- ---------------------------------------------------------------------------------------------------------
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function public.mes_espaces() to authenticated;
grant execute on function public.envoyer(uuid, jsonb) to authenticated;
grant execute on function public.tirer(uuid, text, bigint, integer) to authenticated;
grant execute on function public.infos_espace(uuid) to authenticated;
grant execute on function public.mes_espaces_liste() to authenticated;
grant execute on function public.changer_mon_nom(uuid, text) to authenticated;
grant execute on function public.quitter_espace(uuid) to authenticated;
grant execute on function public.retirer_membre(uuid, uuid) to authenticated;
grant execute on function public.changer_role(uuid, uuid, text) to authenticated;
grant execute on function public.changer_poste(uuid, uuid, text) to authenticated;
grant execute on function public.choisir_mon_poste(uuid, text) to authenticated;
grant execute on function public.placer_membre(uuid, uuid, uuid) to authenticated;
grant execute on function public.choisir_mon_equipe(uuid, uuid) to authenticated;
grant execute on function public.creer_region(uuid, text) to authenticated;
grant execute on function public.modifier_region(uuid, uuid, text) to authenticated;
grant execute on function public.supprimer_region(uuid, uuid) to authenticated;
grant execute on function public.regions_directeur(uuid, uuid, uuid[]) to authenticated;
grant execute on function public.equipes_manager(uuid, uuid, uuid[]) to authenticated;
grant execute on function public.creer_equipe(uuid, text, uuid) to authenticated;
grant execute on function public.modifier_equipe(uuid, uuid, text, uuid, boolean) to authenticated;
grant execute on function public.supprimer_equipe(uuid, uuid) to authenticated;
grant execute on function public.nouveau_code(uuid) to authenticated;
grant execute on function public.renommer_espace(uuid, text) to authenticated;
grant execute on function public.suis_membre() to authenticated;
grant execute on all functions in schema public to service_role;

-- ---------------------------------------------------------------------------------------------------------
-- Le coffre des créations récentes : un dossier privé, lu par les seuls membres. La chaîne de mise à jour y écrit par la
-- fonction « coffre » ; son état de travail (etat/) ne se lit pas depuis l'application.
-- ---------------------------------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit) values ('creations', 'creations', false, 50000000)
on conflict (id) do update set public = false, file_size_limit = 50000000;
drop policy if exists "créations : lecture par les membres" on storage.objects;
create policy "créations : lecture par les membres" on storage.objects for select to authenticated
  using (bucket_id = 'creations' and (name = 'index.json' or name like 'editions/%') and (select public.suis_membre()));
