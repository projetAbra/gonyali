import sys,time,os
sys.path.insert(0,"outils/creations")
import coordonnees as c, construire as k
def m():
    os.makedirs("/tmp/l",exist_ok=True); c.domaines_fr("/tmp/l","/tmp")
    _,prec=k.lire_edition("/tmp/prec"); L=[dict(k.depuis_tuile(e),ecarte=e["ecarte"] or ("d" if "d" in e["drapeaux"] and 0 else "")) for e in prec.values()]
    t=time.time(); cd=c.candidats_sites(L,{},"/tmp/l"); print("candidats",len(cd),time.time()-t,"fr",sum(l[0][0].endswith(".fr") for _,l in cd))
    fr=[y for y in cd if y[1][0][0].endswith(".fr")][::9]; com=[y for y in cd if y[1][0][0].endswith(".com")][::9]
    noms={x["siret"][:9]:x["nom"] for x in L}
    for nom,l in (("fr",fr),("com",com)):
        mem={}; t=time.time(); c.lire_sites(l,mem,240,"2026-12-23"); d=time.time()-t
        v=[x for x in mem.values()]; print(nom,"par seconde",len(v)/d,"SIREN écrit",sum(1 for x in v if x.get("s")),"numéros",sum(1 for x in v if x.get("t")))
        for s,x in list(mem.items()):
            if x.get("s"): print("  ",noms[s][:40],"=>",x["d"],"num" if x["t"] else "sans num"); n=globals().setdefault("n",{}); n[nom]=n.get(nom,0)+1
            if globals().get("n",{}).get(nom,0)>=12: break
if __name__=="__main__": m()
