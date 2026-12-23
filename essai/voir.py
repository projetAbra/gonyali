import requests, duckdb, io, zipfile, subprocess, os, traceback, json, time
S=requests.Session(); S.headers["User-Agent"]="Gonyali/1.0 (+https://projetabra.github.io/gonyali/)"
def bloc(f):
    print("\n=====", f.__name__, flush=True); t=time.time()
    try: f()
    except Exception as e: traceback.print_exc()
    print("  %.0f s"%(time.time()-t), flush=True)
def masque(x): return str(x)[:600]
@bloc
def disque(): print(subprocess.run("df -h / /mnt; nproc; free -g",shell=True,capture_output=True,text=True).stdout)
@bloc
def overture():
    c=duckdb.connect("o.db"); c.execute("INSTALL httpfs; LOAD httpfs; SET s3_region='us-west-2'")
    v=S.get("https://stac.overturemaps.org/catalog.json",timeout=60).json().get("latest"); print("version",v)
    src="s3://overturemaps-us-west-2/release/%s/theme=places/type=place/*"%v
    for r in c.execute("DESCRIBE SELECT * FROM read_parquet('%s')"%src).fetchall(): print("  ",r[0],r[1][:160])
    c.execute("""CREATE TABLE p AS SELECT id, names."primary" nom, phones, websites, emails, addresses[1] a, confidence, operating_status st, sources[1].dataset ds,
      (bbox.xmin+bbox.xmax)/2 lon,(bbox.ymin+bbox.ymax)/2 lat FROM read_parquet('%s')
      WHERE bbox.xmin BETWEEN -5.3 AND 9.7 AND bbox.ymin BETWEEN 41.2 AND 51.2"""%src)
    print(c.execute("SELECT a.country, count(*), count(phones), count(websites), count(emails) FROM p GROUP BY 1 ORDER BY 2 DESC LIMIT 6").fetchall())
    print(c.execute("SELECT ds, st, count(*), count(phones) FROM p WHERE a.country='FR' GROUP BY ALL ORDER BY 3 DESC LIMIT 15").fetchall())
@bloc
def finess():
    r=S.get("https://www.data.gouv.fr/api/1/datasets/r/2ce43ade-8d2c-4d1d-81da-ca06c82abc68",timeout=300); t=r.content.decode("utf-8","replace").split("\n")
    print(r.status_code,len(t)); print(t[0][:300]); [print([(i,x) for i,x in enumerate(l.split(";"))][:26]) for l in t[1:3]]
@bloc
def sante():
    r=S.get("https://www.data.gouv.fr/api/1/datasets/r/fffda7e9-0ea2-4c35-bba0-4496f3af935d",stream=True,timeout=120)
    g=r.iter_lines(); print(next(g).decode("utf-8","replace")); r.close()
@bloc
def rge():
    b="https://data.ademe.fr/data-fair/api/v1/datasets/liste-des-entreprises-rge-2"
    j=S.get(b,timeout=60).json(); print(j.get("count"),[f["key"] for f in j.get("schema",[])])
    j=S.get(b+"/lines?size=2&select=siret,telephone,email,site_internet",timeout=60).json(); print(list(j), list(j["results"][0]), j.get("next"))
@bloc
def bio():
    r=S.get("https://opendata.agencebio.org/api/gouv/operateurs/?departements=14&nb=2&debut=0",timeout=60); print(r.status_code,masque(r.text[:200])); j=r.json(); print(j.get("nbTotal"),{k:type(v).__name__ for k,v in j["items"][0].items()})
@bloc
def afnic():
    for m in ("202612","202611","202610"):
        for n in ("%s_OPENDATA_A-NomsDeDomaineEnPointFr.zip"%m,):
            u="https://www.afnic.fr/wp-media/ftp/documentsOpenData/"+n; r=S.get(u,timeout=600); print(m,r.status_code,len(r.content),r.headers.get("content-type"))
            if r.status_code==200 and r.content[:2]==b"PK":
                z=zipfile.ZipFile(io.BytesIO(r.content)); print(z.namelist()); f=z.open(z.namelist()[0]); L=[f.readline().decode("latin1") for _ in range(4)]; print(*L)
                return
@bloc
def datagouv():
    vus=set()
    for q in ("telephone siret","annuaire professionnels telephone","coordonnées entreprises téléphone email","hébergements classés","diagnostiqueurs immobiliers","commerces téléphone","artisans annuaire","organismes de formation","taxis vtc","restaurants telephone"):
        j=S.get("https://www.data.gouv.fr/api/1/datasets/",params={"q":q,"page_size":12},timeout=60).json()
        for d in j["data"]:
            if d["id"] in vus: continue
            vus.add(d["id"]); print(q,"|",d["title"][:80],"|",(d.get("organization") or {}).get("name"),"|",d["id"],"|",(d.get("last_update") or "")[:10],"|",[(x["format"],x.get("filesize")) for x in d["resources"][:3]] if isinstance(d["resources"],list) else "")
