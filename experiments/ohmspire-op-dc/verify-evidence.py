#!/usr/bin/env python3
"""Independent numerical algorithm for captured solver tables (same implementer).
Uses exact Fraction arithmetic on original graph, not JS nodal results or SPICE deck.
"""
import csv, hashlib, json, math, pathlib, re, sys
from fractions import Fraction as F
SCALE={'':F(1),'k':F(1000),'m':F(1,1000),'µ':F(1,10**6),'n':F(1,10**9)}
def value(p):
    match=re.fullmatch(r'(\d+(?:\.\d+)?) ([kmµn]?)(?:Ω|V)',p['value'])
    assert match,p
    return F(match[1])*SCALE[match[2]]
def terminals(p): return (p['pins']['P'],p['pins']['N']) if p['type']=='vdc' else (p['pins']['one'],p['pins']['two'])
def solve(parts,values):
    nodes={n for p in parts for n in terminals(p)}
    fixed={'0':F(0)}
    for p in parts:
        if p['type']=='vdc':
            x,y=terminals(p)
            fixed[y if x=='0' else x]=(-1 if x=='0' else 1)*values[p['ref']]
    unknown=sorted(nodes-set(fixed))
    n=len(unknown)
    matrix=[[F(0)]*(n+1) for _ in unknown]
    for p in parts:
        if p['type']!='resistor':continue
        x,y=terminals(p)
        conductance=1/values[p['ref']]
        for v,o in ((x,y),(y,x)):
            if v not in unknown:continue
            i=unknown.index(v)
            matrix[i][i]+=conductance
            if o in fixed:matrix[i][n]+=conductance*fixed[o]
            else:matrix[i][unknown.index(o)]-=conductance
    # Exact Gauss-Jordan with no production tolerance or floating pivots.
    for i in range(n):
        p=next(j for j in range(i,n) if matrix[j][i])
        matrix[i],matrix[p]=matrix[p],matrix[i]
        q=matrix[i][i]
        matrix[i]=[v/q for v in matrix[i]]
        for j in range(n):
            if i==j:continue
            q=matrix[j][i]
            matrix[j]=[a-q*b for a,b in zip(matrix[j],matrix[i])]
    volts=fixed|{name:matrix[i][n] for i,name in enumerate(unknown)}
    currents={}
    kcl={k:F(0) for k in volts}
    for p in parts:
        if p['type']!='resistor':continue
        x,y=terminals(p)
        i=(volts[x]-volts[y])/values[p['ref']]
        currents[p['ref']]=i;kcl[x]+=i;kcl[y]-=i
    for p in parts:
        if p['type']!='vdc':continue
        x,y=terminals(p)
        currents[p['ref']]=kcl[y] if x=='0' else -kcl[x]
    return volts,currents
def axis_values(axes,index):
    ticks=[]
    for k,a in enumerate(axes):
        count=(a['stop']-a['start'])//a['step']+1
        first_count=(axes[0]['stop']-axes[0]['start'])//axes[0]['step']+1
        ix=index%count if k==0 else index//first_count
        assert ix<count
        ticks.append(a['start']+a['step']*ix)
    return ticks
maxima={'V':0.0,'A':0.0,'W':0.0,'ohm':0.0,'axis':0.0}
def near(x,y,unit):
    ae=abs(float(x)-float(y))
    maxima[unit]=max(maxima[unit],ae)
    tol={'V':1e-8,'A':1e-10,'W':1e-9,'ohm':1e-8,'axis':1e-9}[unit]
    assert math.isfinite(float(x)) and ae<=tol+1e-8*abs(float(y)),(unit,x,y)
def check(path):
    obj=json.loads(path.read_text());request=obj['request'];a=obj['result']['approval'];result=obj['result']
    assert a==request['approval'];assert result['status']=='DESCRIPTIVE_ONLY' and result['performanceVerdict']=='NOT_TESTED'
    assert hashlib.sha256(path.with_suffix('.cir').read_bytes()).hexdigest()==a['deckHash']
    graph=request['candidate']['project']['design_inputs']
    parts=[p for p in graph['components'] if p['type']!='ground']
    raw=path.with_suffix('.dat').read_text().splitlines()
    assert raw[0].split()==a['columns']
    table=[[float(x) for x in row.split()] for row in raw[1:]]
    assert table==result['table'] and len(table)==a['count']==len(result['data'])
    exported=list(csv.reader(path.with_suffix('.csv').open()))
    assert len(exported)==len(table)+1 and len(set(exported[0]))==len(exported[0])
    csv_rows=[list(map(float,row)) for row in exported[1:]]
    axes=a['analysis'].get('axes',[])
    for idx,(row,data,exported_values) in enumerate(zip(table,result['data'],csv_rows)):
        values={p['ref']:value(p) for p in parts}
        ticks=axis_values(axes,idx)
        for ax,t in zip(axes,ticks):
            if ax['ref'] is not None:values[ax['ref']]=F(t,1000) if ax['unit']=='mV' else F(t)
        if axes:
            near(row[0],F(ticks[0],1000) if axes[0]['unit']=='mV' else F(ticks[0]),'axis')
        else:assert row[0]==0
        volts,currents=solve(parts,values)
        assert len(row)==1+len(a['observations'])
        for value_actual,o in zip(row[1:],a['observations']):
            if o['kind']=='node-voltage':near(value_actual,volts[o['net']],'V')
            elif o['kind']=='branch-current':near(value_actual,currents[o['ref']],'A')
            elif o['kind']=='effective-resistance':near(value_actual,values[o['ref']],'ohm')
            else:raise ValueError(o)
        assert set(data['nodeVoltagesV'])==set(volts)
        for k,v in data['nodeVoltagesV'].items():near(v,volts[k],'V')
        assert len(data['devices'])==len(parts) and set(d['ref'] for d in data['devices'])==set(p['ref'] for p in parts)
        for d in data['devices']:
            p=next(p for p in parts if p['ref']==d['ref'])
            x,y=terminals(p);assert (d['from'],d['to'])==(x,y)
            dv=volts[x]-volts[y];i=currents[d['ref']]
            near(d['voltageV'],dv,'V');near(d['currentA'],i,'A');near(d['powerAbsorbedW'],dv*i,'W')
        assert data['coordinates']==[{'kind':ax['kind'],'ref':ax['ref'],'unit':ax['unit'],'value':t} for ax,t in zip(axes,ticks)]
        temp=next((t for ax,t in zip(axes,ticks) if ax['kind']=='temperature'),a['analysis']['temperatureC'])
        assert data['temperatureC']==temp
        exp=[*ticks,temp,*[data['nodeVoltagesV'][o['net']] for o in a['observations'] if o['kind']=='node-voltage']]
        for d in data['devices']:
            exp.extend((d['voltageV'],d['currentA'],d['powerAbsorbedW']))
            if d['type']=='resistor':exp.append(d['effectiveResistanceOhm'])
        assert exp==exported_values
    print(path.stem, len(table),'exact-rational reference rows checked')
    return len(table)
root=pathlib.Path(sys.argv[1])
paths=sorted(root.glob('*.json'))
assert paths
total=sum(check(p) for p in paths)
print('Total',len(paths),'actual ngspice result tables,',total,'rows')
print('Maximum absolute observed differences',json.dumps(maxima,sort_keys=True))
