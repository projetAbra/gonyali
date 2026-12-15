-- Les postes de l'équipe : direction, encadrement, terrain, VAD, téléprospection.
-- Un poste d'encadrement (« gérant ») lance les campagnes, fixe les objectifs, dessine les territoires et règle les modèles.
-- Les autres appellent, prennent les rendez-vous et voient leurs chiffres. L'administration de l'espace reste à part (rôle admin).

alter table public.membres
  add column if not exists poste text check (poste in ('directeur_bu', 'directeur_regional', 'manager_commercial', 'ic_terrain',
    'manager_vad', 'ic_vad', 'manager_tmk', 'teleprospecteur')),
  add column if not exists poste_demande text check (poste_demande in ('directeur_bu', 'directeur_regional', 'manager_commercial', 'ic_terrain',
    'manager_vad', 'ic_vad', 'manager_tmk', 'teleprospecteur'));
update public.membres set poste = 'directeur_bu' where role = 'admin' and poste is null;

create or replace function public.poste_connu(p text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(p in ('directeur_bu', 'directeur_regional', 'manager_commercial', 'ic_terrain', 'manager_vad', 'ic_vad', 'manager_tmk', 'teleprospecteur'), false)
$$;

create or replace function public.poste_gerant(p text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(p in ('directeur_bu', 'directeur_regional', 'manager_commercial', 'manager_vad', 'manager_tmk'), false)
$$;

create or replace function public.est_gerant(p_espace uuid, p_utilisateur uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.membres m where m.espace = p_espace and m.utilisateur = p_utilisateur
    and (m.role = 'admin' or public.poste_gerant(m.poste)))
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
  v_actuel text;
begin
  if p_poste is not null and not public.poste_connu(p_poste) then raise exception 'Poste inconnu' using errcode = '22023'; end if;
  select poste into v_actuel from public.membres where espace = p_espace and utilisateur = p_utilisateur;
  if not found then raise exception 'Ce membre ne fait pas partie de l''espace' using errcode = 'P0002'; end if;
  if not public.est_admin(p_espace, v_uid)
     and (not public.est_gerant(p_espace, v_uid) or public.poste_gerant(v_actuel) or public.poste_gerant(p_poste)) then
    raise exception 'Seul un administrateur de l''espace peut attribuer ce poste' using errcode = '42501';
  end if;
  update public.membres set poste = p_poste, poste_demande = null where espace = p_espace and utilisateur = p_utilisateur;
  perform public.signaler_membre(p_espace, p_utilisateur);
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

-- L'espace : son nom, mon rôle et mon poste, le code d'invitation (administrateurs et gérants), les membres.
create or replace function public.infos_espace(p_espace uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', e.id, 'nom', e.nom, 'role', m.role, 'nom_membre', m.nom, 'poste', m.poste, 'poste_demande', m.poste_demande,
    'code', case when m.role = 'admin' or public.poste_gerant(m.poste) then e.code end,
    'cree_le', e.cree_le,
    'membres', coalesce((select jsonb_agg(jsonb_build_object('id', x.utilisateur, 'nom', x.nom, 'email', x.email, 'role', x.role,
        'poste', x.poste, 'poste_demande', x.poste_demande, 'vu_le', x.vu_le, 'rejoint_le', x.rejoint_le) order by x.nom)
      from public.membres x where x.espace = e.id), '[]'::jsonb),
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

-- Envoyer des objets. Les objets d'encadrement (campagnes, liste des appelants, listes prioritaires et d'exclusion,
-- objectifs, territoires, réglages d'équipe, vues d'équipe) ne sont acceptés que d'un gérant : les autres sont comptés à part.
create or replace function public.envoyer(p_espace uuid, p_objets jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_plafond bigint := public.maintenant_ms() + 60000;
  v_n integer := 0;
  v_refus integer := 0;
  v_gerant boolean;
  o jsonb;
begin
  if v_uid is null or not exists (select 1 from public.membres m where m.espace = p_espace and m.utilisateur = v_uid) then
    raise exception 'Accès refusé à cet espace' using errcode = '42501';
  end if;
  if jsonb_typeof(p_objets) is distinct from 'array' or jsonb_array_length(p_objets) > 1000 then
    raise exception 'Lot invalide' using errcode = '22023';
  end if;
  v_gerant := public.est_gerant(p_espace, v_uid);
  for o in select value from jsonb_array_elements(p_objets) loop
    if jsonb_typeof(o -> 'donnees') is distinct from 'object' or jsonb_typeof(o -> 'temps') is distinct from 'object'
       or octet_length(o::text) > 1500000 then
      raise exception 'Objet invalide' using errcode = '22023';
    end if;
    if not v_gerant and (
         (o ->> 'type') in ('campagne', 'equipe', 'liste', 'objectif', 'territoire', 'reglage')
         or ((o ->> 'type') = 'vue' and (left(o ->> 'cle', 37) is distinct from v_uid::text || ':' or (o -> 'donnees' ->> 'equipe') = 'true'))) then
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

-- Le créateur d'un espace en est l'administrateur et, par défaut, le directeur BU.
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
  insert into public.membres (espace, utilisateur, nom, email, role, poste, vu_le)
  values (v_id, p_utilisateur, btrim(p_nom), lower(btrim(p_email)), 'admin', 'directeur_bu', now());
  insert into public.signaux (espace) values (v_id);
  return jsonb_build_object('id', v_id, 'nom', btrim(p_nom_espace), 'code', v_code);
end
$$;

-- Un changement d'administration prévient aussi les appareils.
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

revoke execute on function public.poste_connu(text), public.poste_gerant(text), public.est_gerant(uuid, uuid), public.signaler_membre(uuid, uuid),
  public.changer_poste(uuid, uuid, text), public.choisir_mon_poste(uuid, text) from public, anon, authenticated;
grant execute on function public.changer_poste(uuid, uuid, text), public.choisir_mon_poste(uuid, text) to authenticated;
grant execute on function public.poste_connu(text), public.poste_gerant(text), public.est_gerant(uuid, uuid), public.signaler_membre(uuid, uuid),
  public.changer_poste(uuid, uuid, text), public.choisir_mon_poste(uuid, text) to service_role;
