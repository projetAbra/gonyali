import requests, duckdb, io, zipfile, traceback, csv, time
S=requests.Session(); S.headers["User-Agent"]="Gonyali/1.0 (+https://projetabra.github.io/gonyali/)"
def bloc(f):
    print("\n=====", f.__name__, flush=True)
    try: f()
    except Exception: traceback.print_exc()
c=duckdb.connect("o.db"); c.execute("INSTALL httpfs; LOAD httpfs; SET s3_region='us-west-2'")
def m(t):  # numéros masqués dans le journal public
    t=str(t); return t[:7]+"…"+str(len(t))
@bloc
def overture():
    c.execute("""CREATE TABLE p AS SELECT id, names."primary" nom, phones, websites, emails, addresses[1] a, confidence conf, operating_status st, sources, sources[1].dataset ds, basic_category cat
      FROM read_parquet('s3://overturemaps-us-west-2/release/2026-12-16.0/theme=places/type=place/*')
      WHERE bbox.xmin BETWEEN -5.3 AND 9.7 AND bbox.ymin BETWEEN 41.2 AND 51.2 AND addresses[1].country='FR'""")
    for ds in ("BrightQuery","meta","Foursquare","Uberall"):
        print("--",ds)
        for r in c.execute("SELECT nom, phones[1], a, conf, cat, sources[1].record_id, sources[1].update_time, len(sources), websites[1] FROM p WHERE ds=? AND phones IS NOT NULL AND (st IS NULL OR st='open') USING SAMPLE reservoir(12 ROWS) REPEATABLE (3)",[ds]).fetchall():
            print("  ",r[0],"|",m(r[1]),"|",r[2]["freeform"],r[2]["postcode"],r[2]["locality"],"|",r[3],r[4],"|",str(r[5])[:60],str(r[6])[:10],r[7],"|",str(r[8])[:60])
    print(c.execute("SELECT ds, avg(conf), avg((len(phones)>1)::int) FROM p GROUP BY 1").fetchall())
    print(c.execute("WITH t AS (SELECT phones[1] t, count(DISTINCT nom) n FROM p WHERE phones IS NOT NULL GROUP BY 1) SELECT CASE WHEN n=1 THEN 1 WHEN n<=3 THEN 3 WHEN n<=10 THEN 10 ELSE 99 END b, count(*), sum(n) FROM t GROUP BY 1 ORDER BY 1").fetchall())
    print(c.execute("SELECT cat,count(*) FROM p GROUP BY 1 ORDER BY 2 DESC LIMIT 130").fetchall())
    print(c.execute("SELECT left(regexp_replace(phones[1],'[^0-9+]','','g'),4) d, count(*) FROM p WHERE phones IS NOT NULL GROUP BY 1 ORDER BY 2 DESC LIMIT 15").fetchall())
def tete(id):
    j=S.get("https://www.data.gouv.fr/api/1/datasets/%s/"%id,timeout=60).json(); print(j["license"])
    for r in j["resources"][:6]: print("  ",r["title"][:80],r["format"],r["id"],r["last_modified"][:10])
    r=S.get(j["resources"][0]["latest"],timeout=300); t=r.content; 
    print(r.status_code,len(t)); print(t[:1500].decode("utf-8","replace").split("\n")[0])
@bloc
def diag(): tete("5bc5df57634f417a900a5ed0")
@bloc
def atout(): tete("59c36c6a88ee3826d5998a35")
@bloc
def afnic():
    z=zipfile.ZipFile(io.BytesIO(S.get("https://www.afnic.fr/wp-media/ftp/documentsOpenData/202611_OPENDATA_A-NomsDeDomaineEnPointFr.zip",timeout=600).content)); z.extractall("af")
    import glob; f=glob.glob("af/*.csv")[0]
    n={};a=0
    for l in csv.reader(open(f,encoding="latin1"),delimiter=";"):
        if len(l)<12 or l[11] or not l[10].endswith(("2025","2026")) and not l[10].endswith("2024"): continue
        n[(l[6],l[7],bool(l[8]))]=n.get((l[6],l[7],bool(l[8])),0)+1
    print(sorted(n.items(),key=lambda x:-x[1])[:10])
