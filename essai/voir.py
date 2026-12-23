import sys,random,time
sys.path.insert(0,"outils/creations")
import coordonnees as c, json, gzip, os
from collections import Counter
sys.modules["coordonnees"]=c
os.system("git show origin/main:outils/creations/construire.py > /dev/null 2>&1")
import construire as k
_,prec=k.lire_edition("/tmp/prec")
L=[k.depuis_tuile(e) for e in prec.values()]
for x,e in zip(L,prec.values()): x["ecarte"]=e["ecarte"]; x["drapeaux"]=e["drapeaux"]
del prec
cib=[i for i,x in enumerate(L) if not x["ecarte"] and "d" not in x["drapeaux"]]
print("ciblables",len(cib), "employeurs", sum("e" in L[i]["drapeaux"] for i in cib))
garde=c.rapprocher; vus={}
def esp(l,d):
    r=garde(l,d); vus["r"]=r; return r
c.rapprocher=esp
mem=c.completer(L,"/tmp/lieux",{}, "", "2026-12-23", 1200)
n=lambda f:sum(1 for i in cib if f(L[i]))
print("ciblables avec tel",n(lambda x:x["tel"]),"mail",n(lambda x:x["mail"]),"site",n(lambda x:x["site"]), "employeurs avec tel",n(lambda x:x["tel"] and "e" in x["drapeaux"]))
print("par origine ciblables",Counter(L[i]["origine"] for i in cib if L[i]["tel"]))
print("mobiles",n(lambda x:x["tel"][:2] in("06","07")))
print("caen 14:",sum(1 for i in cib if L[i]["insee"].startswith("14")),sum(1 for i in cib if L[i]["insee"].startswith("14") and L[i]["tel"]))
v=list(mem.values()); print("sites: lus",len(v),"siren ecrit",sum(1 for x in v if x.get("s")),"avec num",sum(1 for x in v if x.get("t")))
# contrôle croisé : quand le site (SIREN écrit) donne aussi un numéro, est-ce celui du rapprochement par le nom ?
# échantillons de noms (données ouvertes), sans numéro
import pyarrow.parquet as pq,glob
par={}
for f in glob.glob("/tmp/lieux/lieux-*.parquet"):
    for l in pq.read_table(f,columns=["src","nom","tel","cp","adresse"]).to_pylist():
        if l["tel"]: par.setdefault((l["tel"]),l)
random.seed(5)
for o in "ova":
    ids=[i for i in cib if L[i]["origine"]==o]
    print("--",o)
    for i in random.sample(ids,min(28,len(ids))):
        x=L[i]; l=par.get(x["tel"]) or {}
        print("  ",(x["enseigne"] or "")[:30],"/",x["nom"][:34],x["naf"],"|",x["adresse"][:28],x["cp"],"=>",str(l.get("nom"))[:40],"|",str(l.get("adresse"))[:30],l.get("cp"))
# fiabilité mesurée : mêmes SIRET connus par RGE/FINESS, numéro trouvé par le nom seul
import tempfile,shutil
d=tempfile.mkdtemp()
for f in glob.glob("/tmp/lieux/lieux-o*.parquet"): shutil.copy(f,d)
r2=garde(L,d)
ok=ko=0
for i,x in vus["r"].items():
    y=r2.get(i)
    if x["origine"] in "rbf" and x["tel"] and y and y["tel"] and y["origine"] in "ov":
        ok+=x["tel"]==y["tel"]; ko+=x["tel"]!=y["tel"]
print("contrôle nom/SIRET : identiques",ok,"différents",ko)
