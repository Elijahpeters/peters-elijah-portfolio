#!/usr/bin/env python3
"""Separate analytical verification of captured WASM outputs. No import of JS engine."""
import hashlib,json,math,pathlib,re,sys
folder=pathlib.Path(sys.argv[1])
cases=0;points=0;worst={}
def sha(data):return hashlib.sha256(data).hexdigest()
def si(label):
    m=re.fullmatch(r"(\d+(?:\.\d+)?) ([kmµn]?)[ΩFV](?: peak)?",label)
    assert m,label
    return float(m[1])*{"":1,"k":1000,"m":0.001,"µ":1e-6,"n":1e-9}[m[2]]
def cmp(mode,a,b,rel,abs_=0):
    err=abs(a-b)
    assert math.isfinite(a) and err<=abs_+abs(b)*rel,(mode,a,b)
    worst[mode]=max(worst.get(mode,0),err/(abs(b) or 1))
for f in sorted(folder.glob("*.json")):
    pack=json.loads(f.read_text())
    if not isinstance(pack,dict) or not {"request","result","diagnostic"}<=pack.keys():continue
    rq=pack["request"];r=pack["result"];a=rq["analysis"];mode=a["mode"];parts=rq["candidate"]["project"]["design_inputs"]["components"]
    source=next(p for p in parts if p["ref"]==a["sourceRef"])
    rt=next(p for p in parts if p["type"]=="resistor" and set(p["pins"].values())=={a["inputNet"],a["outputNet"]})
    rb=next(p for p in parts if p["type"]=="resistor" and set(p["pins"].values())=={a["outputNet"],"0"})
    cap=next((p for p in parts if p["type"]=="capacitor"),None)
    u,l,v,C=si(rt["value"]),si(rb["value"]),si(source["value"]),si(cap["value"]) if cap else 0.
    s=u+l;g=l/s;rth=u*l/s
    raw=f.with_suffix(".dat").read_bytes();deck=f.with_suffix(".cir").read_bytes();log=f.with_suffix(".log").read_bytes().decode()
    assert sha(raw)==r["rawHash"] and raw.decode()==r["raw"] and sha(deck)==rq["approval"]["deckHash"] and log=="\n".join(r["log"])+"\n"
    assert r["approval"]==rq["approval"] and r["performanceVerdict"]=="NOT_TESTED"
    rows=[[float(z) for z in line.split()] for line in raw.decode().strip().splitlines()[1:]];points+=len(rows);cases+=1
    if mode=="tf":
        for x,y in zip(rows[0],[g,s,rth]):cmp(mode,x,y,1e-10)
    elif mode=="sens":
        for x,y in zip(rows[0],[-v*l/s**2,v*u/s**2,g]):cmp(mode,x,y,3e-6)
    elif mode=="noise":
        for i,(freq,out,inoise) in enumerate(rows):
            cmp(mode,freq,a["startHz"]*10**(i/a["pointsPerDecade"]),1e-10)
            # Nyquist noise model, exact temperature relation and first-order filtering.
            H=g/math.hypot(1,2*math.pi*freq*rth*C);ref=math.sqrt(4*1.380649e-23*(a["temperatureC"]+273.15)*rth)*H/g
            cmp(mode,out,ref,1e-6);cmp(mode,inoise,ref/H,1e-6)
    elif mode=="pz":
        cmp(mode,rows[0][0],-1/(rth*C),1e-9);cmp(mode,rows[0][1],0,0,1e-10)
    elif mode=="temperature":
        for x,y in zip(rows[0],[v,v*g,-v/s]):cmp(mode,x,y,1e-10)
    elif mode=="four":
        freq=source["sineHz"]
        for t,vin,out in rows:
            reference=v*math.sin(2*math.pi*freq*t);cmp("four-trace-in",vin,reference,1e-9,1e-9);cmp("four-trace-out",out,reference*g,1e-9,1e-9)
        native=[]
        for line in log.splitlines():
            if re.match(r"^stdout \d+\s+",line):native.append([float(x) for x in line[7:].split()])
        assert len(native)==10
        for i,row in enumerate(native):
            assert row[0]==i
            cmp("four-harmonic-frequency",row[1],i*freq,1e-10)
            if i==1:cmp("four-fundamental",row[2],v*g,1e-5)
            else:cmp("four-ideal-zero-harmonics",row[2],0,0,v*g*1e-5)
        thd=100*math.hypot(*(row[2] for row in native[2:]))/native[1][2]
        cmp("four-thd",r["data"]["thdPercent"],thd,1e-4,1e-8)
    else:raise AssertionError(mode)
    print(f.name,mode,len(rows),"verified against separate closed-form oracle")
assert cases>=13
print(json.dumps({"cases":cases,"sampleRows":points,"max_relative_or_absolute_for_zero":worst},indent=2))
