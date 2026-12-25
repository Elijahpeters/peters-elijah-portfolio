"""Reproduce electrical identity and exact rational ideal-resistor references
from raw emitted OP decks and separate labelled graph plans. This is a second
local method, not an independent reviewer verdict."""
import sys, pathlib, json, hashlib, re
from fractions import Fraction as F

root = pathlib.Path(sys.argv[1])
models = {
    'DIVIDER_H2_V1': ('OHM_DIV_H2', ('IN','OUT','REF'), 1000, 2000),
    'DIVIDER_L3_V1': ('OHM_DIV_L3', ('REF','OUT','IN'), 3000, 1000)
}
sha = lambda b: hashlib.sha256(b).hexdigest()
def canon(x):
    return json.dumps(x, sort_keys=True, ensure_ascii=False, separators=(',',':')).encode()
def qkey(p): return p['ref']
def rec_of(plan, name): return next(x for x in plan['manifest']['models'] if x['id']==name)
n=0
maxv=0.0
maxi=0.0
for report in sorted(root.glob('*.json')):
    if report.stem=='summary': continue
    data=json.loads(report.read_text())
    if 'plan' not in data: continue
    n+=1
    p=data['plan']; m=p['manifest']; g=p['graph']; receipt=data['receipt']
    deck=(root/(report.stem+'.cir')).read_bytes()
    raw=(root/(report.stem+'.dat')).read_bytes()
    assert p['deck'].encode()==deck and sha(deck)==m['deckHash']==receipt['deckHash']
    assert sha(raw)==receipt['rawHash']
    assert sha(canon(g))==m['graphHash']
    body={k:v for k,v in m.items() if k!='approvalDigest'}
    assert sha(canon(body))==m['approvalDigest']==receipt['approvalDigest']
    assert sha(canon(g['source']))==m['sourceHash']
    assert receipt['performanceVerdict']=='NOT_TESTED' and receipt['state']=='DESCRIPTIVE_ONLY'
    aliases=m['aliases']
    lines=deck.decode().splitlines()
    # Deck content, exact model bytes and role order are parsed separately,
    # checked against the frozen synthetic fixture definitions.
    for mid in {x['modelId'] for x in g['instances']}:
        name, ports, upper, lower=models[mid]
        definition=f'.subckt {name} {" ".join(ports)}\nRtop IN OUT {upper}\nRbottom OUT REF {lower}\n.ends {name}\n'
        assert deck.decode().count(definition)==1
        assert sha(definition.encode())==rec_of(p,mid)['definitionHash']
    xlines=[l for l in lines if re.match(r'^X\d+ ',l)]
    assert len(xlines)==len(g['instances'])
    edges=[]
    for i,row in enumerate(sorted(g['instances'],key=qkey)):
        name, ports, upper, lower=models[row['modelId']]
        assert xlines[i]=='X'+str(i+1)+' '+' '.join(aliases[row['pins'][r]] for r in ports)+' '+name
        a,b,z=(row['pins'][r] for r in ('IN','OUT','REF'))
        edges.extend(((a,b,upper),(b,z,lower)))
    for i,r in enumerate(sorted(g['loads'],key=qkey)):
        assert f'R{i+1} {aliases[r["a"]]} {aliases[r["b"]]} {r["ohms"]}' in lines
        edges.append((r['a'],r['b'],r['ohms']))
    src=g['source']['positiveNet']
    vsrc=F(g['source']['millivolts'],1000)
    source_line=next(l for l in lines if l.startswith('VEX ')).split()
    assert source_line[:4]==['VEX',aliases[src],'0','DC'] and F(source_line[4])==vsrc
    ns=[x for x in aliases if x not in ('0',src)]
    A=[[F(0) for _ in range(len(ns)+1)] for _ in ns]
    for i,node in enumerate(ns):
        for a,b,r in edges:
            if node not in (a,b):continue
            other=b if node==a else a
            c=F(1,r);A[i][i]+=c
            if other==src:A[i][-1]+=c*vsrc
            elif other!='0':A[i][ns.index(other)]-=c
    for i in range(len(ns)):
        j=next(j for j in range(i,len(ns)) if A[j][i])
        A[i],A[j]=A[j],A[i]; pvt=A[i][i]; A[i]=[x/pvt for x in A[i]]
        for j in range(len(ns)):
            if j!=i:
                scale=A[j][i];A[j]=[a-scale*b for a,b in zip(A[j],A[i])]
    volts={'0':F(0),src:vsrc,**{node:A[i][-1] for i,node in enumerate(ns)}}
    branch=-sum((vsrc-volts[b if a==src else a])/r for a,b,r in edges if src in (a,b))
    head,row=raw.decode().strip().splitlines()
    columns=head.split();values=list(map(F,row.split()))
    assert columns==m['columns'] and len(values)==len(columns) and values[0]==1
    values=dict(zip(columns,values))
    for name,alias in aliases.items():
        if name=='0':continue
        err=float(abs(values[f'v({alias})']-volts[name]))
        maxv=max(maxv,err)
        assert err<=1e-10 and abs(float(values[f'v({alias})'])-receipt['voltages'][name])<=1e-15
    err=float(abs(values['i(vex)']-branch)); maxi=max(maxi,err)
    assert err<=1e-10 and abs(float(values['i(vex)'])-receipt['sourceBranchA'])<=1e-15
assert n==24,n
print(json.dumps({'method':'exact Fraction nodal solution from emitted graph and hard-coded independent model reference', 'decks':n,'max_voltage_deviation_V':maxv,'max_signed_source_current_deviation_A':maxi},sort_keys=True))
