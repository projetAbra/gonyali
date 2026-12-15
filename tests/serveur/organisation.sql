\set ON_ERROR_STOP 1
insert into auth.users select ('00000000-0000-0000-0000-00000000000' || x)::uuid, x || '@x.fr' from unnest(array['a','b','c','d','e','f']) x;
create temp table ctx (espace uuid);
insert into ctx select (public.creer_espace_pour('00000000-0000-0000-0000-00000000000a', 'BU', 'Alain', 'a@x.fr') ->> 'id')::uuid;
select count(*) from (select public.rejoindre_espace_pour(('00000000-0000-0000-0000-00000000000' || x)::uuid, (select espace from ctx), upper(x), x || '@x.fr') from unnest(array['b','c','d','e','f']) x) z;
create or replace function pg_temp.refuse(q text) returns void language plpgsql as $$
begin
  begin execute q; exception when insufficient_privilege then return; end;
  raise exception 'aurait dû refuser : %', q;
end $$;
create or replace function pg_temp.qui(x text) returns void language sql as $$ select set_config('test.uid', '00000000-0000-0000-0000-00000000000' || x, false) $$;
create or replace function pg_temp.obj(t text, c text, d jsonb) returns jsonb language sql as $$
  select jsonb_build_object('type', t, 'cle', c, 'donnees', d, 'temps', (select coalesce(jsonb_object_agg(k, 1), '{}') from jsonb_object_keys(d) k)) $$;
do $$
declare
  e uuid := (select espace from ctx); r1 uuid; r2 uuid; t1 uuid; t2 uuid; t3 uuid; j jsonb; r text;
  a uuid := '00000000-0000-0000-0000-00000000000a'; b uuid := '00000000-0000-0000-0000-00000000000b'; c uuid := '00000000-0000-0000-0000-00000000000c';
  d uuid := '00000000-0000-0000-0000-00000000000d'; f uuid := '00000000-0000-0000-0000-00000000000f'; ee uuid := '00000000-0000-0000-0000-00000000000e';
begin
  perform pg_temp.qui('a');
  r1 := public.creer_region(e, 'Normandie'); r2 := public.creer_region(e, 'Bretagne');
  t1 := public.creer_equipe(e, 'Agence Caen', r1); t2 := public.creer_equipe(e, 'TMK Rennes', r2); t3 := public.creer_equipe(e, 'VAD', null);
  perform pg_temp.qui('b');
  r := public.choisir_mon_poste(e, 'directeur_regional'); assert r = 'demande';
  perform pg_temp.refuse(format('select public.creer_region(%L, %L)', e, 'Sud'));
  perform pg_temp.qui('a');
  perform public.changer_poste(e, b, 'directeur_regional');
  perform public.regions_directeur(e, b, array[r2]);
  perform pg_temp.qui('c');
  r := public.choisir_mon_poste(e, 'manager_tmk'); assert r = 'demande';
  perform pg_temp.qui('b');
  perform public.changer_poste(e, c, 'manager_tmk');       -- le directeur régional confirme un manager sans équipe
  perform public.placer_membre(e, c, t2);
  perform pg_temp.refuse(format('select public.placer_membre(%L, %L, %L)', e, c, t1));   -- Caen n'est pas dans sa région
  perform pg_temp.qui('d');
  r := public.choisir_mon_poste(e, 'teleprospecteur'); assert r = 'attribue';
  perform public.choisir_mon_equipe(e, t2);
  perform pg_temp.refuse(format('select public.choisir_mon_equipe(%L, %L)', e, t1));     -- déjà dans une équipe
  perform pg_temp.qui('e');
  r := public.choisir_mon_poste(e, 'ic_terrain');
  perform pg_temp.qui('c');
  perform pg_temp.refuse(format('select public.placer_membre(%L, %L, %L)', e, ee, t1));
  perform public.placer_membre(e, ee, t2);
  perform pg_temp.qui('b');
  perform pg_temp.refuse(format('select public.placer_membre(%L, %L, %L)', e, ee, t1));
  perform pg_temp.qui('a');
  perform public.placer_membre(e, ee, t1);
  perform pg_temp.qui('c');
  perform pg_temp.refuse(format('select public.changer_poste(%L, %L, %L)', e, ee, 'teleprospecteur'));   -- E est à Caen
  perform public.changer_poste(e, d, 'ic_vad');
  perform pg_temp.refuse(format('select public.changer_poste(%L, %L, %L)', e, d, 'manager_vad'));
  perform pg_temp.refuse(format('select public.changer_poste(%L, %L, %L)', e, b, 'teleprospecteur'));
  perform pg_temp.refuse(format('select public.retirer_membre(%L, %L)', e, d));
  perform public.modifier_equipe(e, t2, 'TMK Rennes', null, false);
  perform pg_temp.refuse(format('select public.modifier_equipe(%L, %L, null, %L, true)', e, t2, r1));
  perform pg_temp.refuse(format('select public.creer_equipe(%L, %L, %L)', e, 'Autre', r2));
  perform pg_temp.qui('b');
  perform pg_temp.refuse(format('select public.changer_poste(%L, %L, %L)', e, c, 'directeur_regional'));
  perform pg_temp.refuse(format('select public.changer_poste(%L, %L, %L)', e, a, 'ic_vad'));
  perform public.creer_equipe(e, 'TMK Brest', r2);
  perform pg_temp.refuse(format('select public.creer_equipe(%L, %L, %L)', e, 'X', r1));
  perform pg_temp.refuse(format('select public.creer_equipe(%L, %L, null)', e, 'Y'));
  perform pg_temp.refuse(format('select public.modifier_equipe(%L, %L, null, %L, true)', e, t2, r1));
  perform pg_temp.refuse(format('select public.supprimer_equipe(%L, %L)', e, t1));
  -- Les objets d'encadrement
  perform pg_temp.qui('d');
  j := public.envoyer(e, jsonb_build_array(pg_temp.obj('campagne', 'k1', jsonb_build_object('nom', 'X', 'equipe', t2)), pg_temp.obj('prospect', 'p1', '{"nom":"P"}'),
    pg_temp.obj('vue', d::text || ':v1', '{"nom":"Ma vue"}'), pg_temp.obj('vue', d::text || ':v2', jsonb_build_object('nom', 'Pour l''équipe', 'portee', 'equipe', 'equipe', t2)),
    pg_temp.obj('equipe', 'appelants', '{"liste":["D"]}')));
  assert (j ->> 'n')::int = 2 and (j ->> 'refuses')::int = 3, 'TP : ' || j::text;
  perform pg_temp.qui('c');
  j := public.envoyer(e, jsonb_build_array(pg_temp.obj('campagne', 'k2', jsonb_build_object('nom', 'TMK', 'equipe', t2)), pg_temp.obj('campagne', 'k3', jsonb_build_object('nom', 'Caen', 'equipe', t1)),
    pg_temp.obj('campagne', 'k4', '{"nom":"BU"}'), pg_temp.obj('equipe', 'appelants', '{"liste":["D"]}'), pg_temp.obj('vue', 'eq:1', jsonb_build_object('nom', 'Vue TMK', 'portee', 'equipe', 'equipe', t2))));
  assert (j ->> 'n')::int = 3 and (j ->> 'refuses')::int = 2, 'manager : ' || j::text;
  j := public.envoyer(e, jsonb_build_array(pg_temp.obj('campagne', 'k2', '{"objectif":5}'), pg_temp.obj('campagne', 'k2', jsonb_build_object('equipe', t1))));
  assert (j ->> 'n')::int = 1 and (j ->> 'refuses')::int = 1, 'manager, déplacement : ' || j::text;
  perform pg_temp.qui('b');
  j := public.envoyer(e, jsonb_build_array(pg_temp.obj('campagne', 'k2', '{"archivee":true}'), pg_temp.obj('campagne', 'k5', jsonb_build_object('nom', 'Caen', 'equipe', t1)),
    pg_temp.obj('liste', 'exclusions', '{"valeur":null}')));
  assert (j ->> 'n')::int = 1 and (j ->> 'refuses')::int = 2, 'directeur régional : ' || j::text;
  perform pg_temp.qui('a');
  j := public.envoyer(e, jsonb_build_array(pg_temp.obj('liste', 'exclusions', '{"valeur":null}'), pg_temp.obj('campagne', 'k6', '{"nom":"BU"}'), pg_temp.obj('campagne', 'k5', jsonb_build_object('nom', 'Caen', 'equipe', t1))));
  assert (j ->> 'n')::int = 3 and (j ->> 'refuses')::int = 0, 'direction BU : ' || j::text;
  perform pg_temp.qui('c');
  j := public.envoyer(e, jsonb_build_array(pg_temp.obj('campagne', 'k6', '{"nom":"Pris"}'), pg_temp.obj('campagne', 'k5', '{"_supprime":true}')));
  assert (j ->> 'refuses')::int = 2, 'manager sur la BU et sur Caen : ' || j::text;
  -- Ce que voit un manager
  j := public.infos_espace(e);
  assert (j ->> 'equipe')::uuid = t2 and jsonb_array_length(j -> 'org_regions') = 2 and jsonb_array_length(j -> 'org_equipes') = 4 and jsonb_typeof(j -> 'code') = 'string', j::text;
  -- Le directeur régional retire un membre de sa région ; la région supprimée sort de ses régions.
  perform pg_temp.qui('b');
  perform public.retirer_membre(e, d);
  assert not exists (select 1 from public.membres where utilisateur = d);
  perform pg_temp.qui('a');
  perform public.supprimer_region(e, r2);
  assert (select regions from public.membres where utilisateur = b) = '{}' and (select region from public.equipes where id = t2) is null;
  perform pg_temp.qui('b');
  perform pg_temp.refuse(format('select public.placer_membre(%L, %L, %L)', e, f, t2));   -- plus de région, plus d'équipe à gérer
  raise notice 'ORGANISATION OK';
end $$;
