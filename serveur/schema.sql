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

create table public.membres (
  espace uuid not null references public.espaces (id) on delete cascade,
  utilisateur uuid not null references auth.users (id) on delete cascade,
  nom text not null check (char_length(btrim(nom)) between 1 and 60),
  email text,
  role text not null default 'membre' check (role in ('admin', 'membre')),
  rejoint_le timestamptz not null default now(),
  vu_le timestamptz,
  primary key (espace, utilisateur)
);
create index membres_utilisateur on public.membres (utilisateur);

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

revoke all on public.espaces, public.membres, public.objets, public.signaux, public.tentatives from anon, authenticated;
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

-- ---------------------------------------------------------------------------------------------------------
-- Ce que l'application appelle (membre connecté)
-- ---------------------------------------------------------------------------------------------------------

-- Envoyer des objets : [{ type, cle, donnees: { champ: valeur }, temps: { champ: millisecondes } }, …]
create or replace function public.envoyer(p_espace uuid, p_objets jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_plafond bigint := public.maintenant_ms() + 60000;
  v_n integer := 0;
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
  return jsonb_build_object('n', v_n, 'maintenant', public.maintenant_ms());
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
    'id', e.id, 'nom', e.nom, 'role', m.role, 'nom_membre', m.nom,
    'code', case when m.role = 'admin' then e.code end,
    'cree_le', e.cree_le,
    'membres', coalesce((select jsonb_agg(jsonb_build_object('id', x.utilisateur, 'nom', x.nom, 'email', x.email, 'role', x.role,
        'vu_le', x.vu_le, 'rejoint_le', x.rejoint_le) order by x.nom)
      from public.membres x where x.espace = e.id), '[]'::jsonb),
    'maintenant', public.maintenant_ms())
  from public.espaces e
  join public.membres m on m.espace = e.id and m.utilisateur = (select auth.uid())
  where e.id = p_espace
$$;

create or replace function public.mes_espaces_liste() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'nom', e.nom, 'role', m.role, 'nom_membre', m.nom) order by e.nom), '[]'::jsonb)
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
begin
  perform public.verifier_admin(p_espace);
  if p_utilisateur = (select auth.uid()) then
    raise exception 'Pour partir vous-même, utilisez « Quitter l''espace »' using errcode = 'P0001';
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
  if (select count(*) from public.espaces where cree_le > now() - interval '1 hour') >= 30 then
    raise exception 'Trop d''espaces créés en peu de temps. Réessayez dans une heure.' using errcode = 'P0001';
  end if;
  loop
    v_code := public.code_aleatoire();
    exit when not exists (select 1 from public.espaces where code = v_code);
  end loop;
  insert into public.espaces (nom, code, cree_par) values (btrim(p_nom_espace), v_code, p_utilisateur) returning id into v_id;
  insert into public.membres (espace, utilisateur, nom, email, role, vu_le)
  values (v_id, p_utilisateur, btrim(p_nom), lower(btrim(p_email)), 'admin', now());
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
grant execute on function public.nouveau_code(uuid) to authenticated;
grant execute on function public.renommer_espace(uuid, text) to authenticated;
grant execute on all functions in schema public to service_role;
