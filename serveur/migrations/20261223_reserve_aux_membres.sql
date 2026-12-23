-- Gonyali réservé aux membres : plus de création d'espace, et les créations récentes dans un coffre privé.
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
revoke execute on function public.creer_espace_pour(uuid, text, text, text) from public, anon, authenticated;

-- L'appelant fait-il partie d'un espace ? La clé du coffre des créations récentes.
create or replace function public.suis_membre() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.membres where utilisateur = (select auth.uid()))
$$;
revoke execute on function public.suis_membre() from public, anon;
grant execute on function public.suis_membre() to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------------
-- Le coffre des créations récentes : un dossier privé, lu par les seuls membres. La chaîne de mise à jour y écrit par la
-- fonction « coffre » ; son état de travail (etat/) ne se lit pas depuis l'application.
-- ---------------------------------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit) values ('creations', 'creations', false, 50000000)
on conflict (id) do update set public = false, file_size_limit = 50000000;
drop policy if exists "créations : lecture par les membres" on storage.objects;
create policy "créations : lecture par les membres" on storage.objects for select to authenticated
  using (bucket_id = 'creations' and (name = 'index.json' or name like 'editions/%') and (select public.suis_membre()));
