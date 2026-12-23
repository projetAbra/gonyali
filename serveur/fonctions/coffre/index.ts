// Gonyali by Serhat : l'accès de la chaîne de mise à jour au coffre des créations récentes (fonction Supabase Edge, Deno).
// Aucun secret à poser : la tâche programmée du dépôt prouve qui elle est avec le jeton signé que GitHub lui remet (OIDC),
// et reçoit en échange des adresses d'envoi ou de lecture à durée courte, pour des fichiers du seul coffre « creations ».
import { createClient } from "npm:@supabase/supabase-js@2.120.0";
import { createRemoteJWKSet, jwtVerify } from "npm:jose@5.9.6";

const DEPOT = "projetAbra/gonyali";
const TACHE = DEPOT + "/.github/workflows/creations.yml@refs/heads/main";
const EMETTEUR = "https://token.actions.githubusercontent.com";
const PUBLIC_VISE = "gonyali-coffre";
const COFFRE = "creations";
const CHEMIN = /^(index\.json|etat\/[a-z0-9.\-]{1,80}|editions\/[0-9a-z\-]{1,60}\/(naf\.json|t\/\d{1,2}-\d{1,6}-\d{1,6}\.tsv\.gz))$/;
const EDITION = /^[0-9a-z\-]{1,60}$/;

const cles = createRemoteJWKSet(new URL(EMETTEUR + "/.well-known/jwks"));
const admin = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "", { auth: { persistSession: false, autoRefreshToken: false } });
const boite = admin.storage.from(COFFRE);
const repondre = (statut: number, corps: unknown) => new Response(JSON.stringify(corps), { status: statut, headers: { "Content-Type": "application/json; charset=utf-8" } });

async function autorise(req: Request): Promise<boolean> {
  const jeton = (req.headers.get("X-Jeton-GitHub") ?? "").trim();
  if (!jeton) return false;
  try {
    const { payload: p } = await jwtVerify(jeton, cles, { issuer: EMETTEUR, audience: PUBLIC_VISE, algorithms: ["RS256"] });
    return p.repository === DEPOT && p.ref === "refs/heads/main" && p.workflow_ref === TACHE
      && ["push", "schedule", "workflow_dispatch"].includes(String(p.event_name));
  } catch {
    return false;
  }
}

function chemins(v: unknown): string[] | null {
  if (!Array.isArray(v) || !v.length || v.length > 100) return null;
  return v.every((x) => typeof x === "string" && CHEMIN.test(x)) ? v as string[] : null;
}

// Les fichiers d'un dossier, tous niveaux confondus.
async function fichiersDe(dossier: string): Promise<string[]> {
  const l: string[] = [];
  for (let debut = 0; ; debut += 1000) {
    const { data, error } = await boite.list(dossier, { limit: 1000, offset: debut });
    if (error) throw error;
    for (const x of data ?? []) {
      if (x.id) l.push(dossier + "/" + x.name);
      else l.push(...await fichiersDe(dossier + "/" + x.name));
    }
    if ((data ?? []).length < 1000) return l;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return repondre(405, { erreur: "Méthode non prise en charge." });
  if (!(await autorise(req))) return repondre(403, { erreur: "Accès refusé." });
  try {
    const c = await req.json();
    if (c.action === "envoyer") {
      const l = chemins(c.chemins);
      if (!l) return repondre(400, { erreur: "Chemins invalides." });
      const urls = await Promise.all(l.map(async (x) => {
        const { data, error } = await boite.createSignedUploadUrl(x, { upsert: true });
        if (error) throw error;
        return data.signedUrl;
      }));
      return repondre(200, { urls });
    }
    if (c.action === "lire") {
      const l = chemins(c.chemins);
      if (!l) return repondre(400, { erreur: "Chemins invalides." });
      const { data, error } = await boite.createSignedUrls(l, 900);
      if (error) throw error;
      return repondre(200, { urls: l.map((_, i) => data?.[i]?.signedUrl ?? null) });
    }
    if (c.action === "nettoyer") {
      // Ne garder que les éditions citées : la courante, et la précédente pour les pages encore ouvertes.
      const garder = Array.isArray(c.garder) ? c.garder.filter((x: unknown) => typeof x === "string" && EDITION.test(x)) : [];
      if (!garder.length) return repondre(400, { erreur: "Rien à garder." });
      const { data, error } = await boite.list("editions", { limit: 100 });
      if (error) throw error;
      let n = 0;
      for (const d of data ?? []) {
        if (d.id || garder.includes(d.name)) continue;
        const l = await fichiersDe("editions/" + d.name);
        for (let i = 0; i < l.length; i += 500) {
          const r = await boite.remove(l.slice(i, i + 500));
          if (r.error) throw r.error;
        }
        n += l.length;
      }
      return repondre(200, { supprimes: n });
    }
    return repondre(400, { erreur: "Action inconnue." });
  } catch (e) {
    console.error("coffre", e instanceof Error ? e.message : e);
    return repondre(500, { erreur: "Le coffre a rencontré un problème." });
  }
});
