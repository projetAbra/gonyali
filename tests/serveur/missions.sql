-- La création d'espace est fermée dès qu'il en existe un ; on repart ensuite d'une base vide.
do $$ begin
  begin
    perform public.creer_espace_pour('00000000-0000-0000-0000-000000000101', 'Pirate', 'X', 'x@x.fr');
    raise exception 'un second espace a pu être créé';
  exception when sqlstate 'P0001' then
    if sqlerrm not like 'La création d''espace est fermée%' then raise; end if;
  end;
end $$;
-- Le coffre : un membre lit les éditions, pas l'état de travail ; un compte sans espace et un visiteur ne lisent rien.
insert into storage.objects (bucket_id, name) values ('creations', 'index.json'), ('creations', 'editions/x/t/1-1-1.tsv.gz'), ('creations', 'etat/sites.json.gz'), ('autre', 'index.json');
do $$ declare n int; begin
  set local role authenticated;
  perform set_config('test.uid', '00000000-0000-0000-0000-00000000000a', true);
  select count(*) into n from storage.objects; if n <> 2 then raise exception 'membre : % fichiers', n; end if;
  perform set_config('test.uid', '00000000-0000-0000-0000-0000000009ff', true);
  select count(*) into n from storage.objects; if n <> 0 then raise exception 'sans espace : % fichiers', n; end if;
  set local role anon;
  select count(*) into n from storage.objects; if n <> 0 then raise exception 'visiteur : % fichiers', n; end if;
  reset role;
  perform set_config('test.uid', '', true);
end $$;
delete from public.espaces;

\set ON_ERROR_STOP 1
-- Les missions cumulées : un directeur BU qui dirige deux régions et manage deux agences, une manager qui a deux équipes,
-- un IC à qui la direction confie une région. Ce que chacun gère est la réunion de ses missions.
insert into auth.users select ('00000000-0000-0000-0000-0000000001' || x)::uuid, 'm' || x || '@x.fr' from unnest(array['01', '02', '03', '04', '05']) x;
create temp table ctx_m (espace uuid);
insert into ctx_m select (public.creer_espace_pour('00000000-0000-0000-0000-000000000101', 'BU France', 'Serhat', 'm01@x.fr') ->> 'id')::uuid;
select count(*) from (select public.rejoindre_espace_pour(('00000000-0000-0000-0000-0000000001' || x)::uuid, (select espace from ctx_m), 'M' || x, 'm' || x || '@x.fr')
  from unnest(array['02', '03', '04', '05']) x) z;
create or replace function pg_temp.refuse(q text) returns void language plpgsql as $$
begin
  begin execute q; exception when insufficient_privilege then return; end;
  raise exception 'aurait dû refuser : %', q;
end $$;
create or replace function pg_temp.obj(t text, c text, d jsonb) returns jsonb language sql as $$
  select jsonb_build_object('type', t, 'cle', c, 'donnees', d, 'temps', (select coalesce(jsonb_object_agg(k, 1), '{}') from jsonb_object_keys(d) k)) $$;
do $$
declare
  e uuid := (select espace from ctx_m); rn uuid; ri uuid; tc uuid; tr uuid; tk uuid; j jsonb;
  s uuid := '00000000-0000-0000-0000-000000000101'; o uuid := '00000000-0000-0000-0000-000000000102';
  t uuid := '00000000-0000-0000-0000-000000000103'; i uuid := '00000000-0000-0000-0000-000000000104';
begin
  perform set_config('test.uid', s::text, false);
  rn := public.creer_region(e, 'Normandie'); ri := public.creer_region(e, 'Île-de-France');
  tc := public.creer_equipe(e, 'Caen', rn); tr := public.creer_equipe(e, 'Rouen', rn); tk := public.creer_equipe(e, 'Courbevoie', ri);
  -- Le directeur BU se confie ses missions : deux régions, deux agences.
  perform public.regions_directeur(e, s, array[rn, ri]);
  perform public.equipes_manager(e, s, array[tk, tr, tk]);
  j := public.infos_espace(e);
  assert jsonb_array_length(j -> 'regions') = 2 and jsonb_array_length(j -> 'equipes_gerees') = 2, j::text;
  assert public.niveau_de(e, s) = 'bu';
  -- Sofia : manager de Caen par son poste, et de Rouen par mission.
  perform public.changer_poste(e, o, 'manager_commercial');
  perform public.placer_membre(e, o, tc);
  perform public.equipes_manager(e, o, array[tr]);
  assert public.gere_equipe(e, o, tc) and public.gere_equipe(e, o, tr) and not public.gere_equipe(e, o, tk);
  -- Elle place un téléprospecteur à Rouen ; elle ne confie pas de mission, ni ne s'en donne une hors de ses équipes.
  perform set_config('test.uid', t::text, false);
  perform public.choisir_mon_poste(e, 'teleprospecteur');
  perform set_config('test.uid', o::text, false);
  perform public.placer_membre(e, t, tr);
  -- Lui écrit un message et note ce qu'il a lu : ce ne sont pas des objets d'encadrement.
  perform set_config('test.uid', t::text, false);
  j := public.envoyer(e, jsonb_build_array(pg_temp.obj('message', 'm1', '{"texte":"Bonjour","fil":"bu"}'), pg_temp.obj('lu', t::text, '{"fils":{"bu":"2026-12-23"},"vues":{}}')));
  assert (j ->> 'n')::int = 2 and (j ->> 'refuses')::int = 0, 'message refusé : ' || j::text;
  perform set_config('test.uid', o::text, false);
  assert (select count(*) from public.objets x where x.espace = e and x.type in ('message', 'lu')) = 2, 'message non gardé';
  perform pg_temp.refuse(format('select public.equipes_manager(%L, %L, %L)', e, t, array[tr]));
  perform pg_temp.refuse(format('select public.equipes_manager(%L, %L, %L)', e, o, array[tr, tk]));
  j := public.envoyer(e, jsonb_build_array(pg_temp.obj('campagne', 'r1', jsonb_build_object('nom', 'Rouen', 'equipe', tr)),
    pg_temp.obj('campagne', 'k1', jsonb_build_object('nom', 'Courbevoie', 'equipe', tk))));
  assert (j ->> 'n')::int = 1 and (j ->> 'refuses')::int = 1, 'manager de deux équipes : ' || j::text;
  j := public.infos_espace(e);
  assert jsonb_typeof(j -> 'code') = 'string' and (j -> 'equipes_gerees') = to_jsonb(array[tr]), j::text;
  -- Un IC à qui la direction confie l'Île-de-France : il en gère les équipes, et seulement elles.
  perform set_config('test.uid', i::text, false);
  perform public.choisir_mon_poste(e, 'ic_terrain');
  perform set_config('test.uid', s::text, false);
  perform public.regions_directeur(e, i, array[ri]);
  assert public.niveau_de(e, i) = 'region' and public.gere_equipe(e, i, tk) and not public.gere_equipe(e, i, tc);
  perform set_config('test.uid', i::text, false);
  perform public.equipes_manager(e, i, array[tk]);                                   -- lui-même, une équipe de sa région
  perform pg_temp.refuse(format('select public.equipes_manager(%L, %L, %L)', e, o, array[tr, tk]));   -- Sofia n'est pas de sa région
  perform pg_temp.refuse(format('select public.equipes_manager(%L, %L, %L)', e, i, array[tk, tc]));   -- Caen n'est pas de sa région
  perform public.creer_equipe(e, 'Paris', ri);
  perform pg_temp.refuse(format('select public.creer_equipe(%L, %L, %L)', e, 'Le Havre', rn));
  -- Une équipe supprimée sort des missions.
  perform set_config('test.uid', s::text, false);
  perform public.supprimer_equipe(e, tr);
  assert (select equipes_gerees from public.membres where espace = e and utilisateur = s) = array[tk]
     and (select equipes_gerees from public.membres where espace = e and utilisateur = o) = '{}', 'équipe supprimée encore managée';
  assert public.niveau_de(e, o) = 'equipe' and not public.gere_equipe(e, o, tr);
  raise notice 'MISSIONS OK';
end $$;
