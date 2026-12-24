"""Separate Python analytical verification of actual raw WASM data.
Usage: python verify-evidence.py <evidence-directory>
This is a separate algorithm, not independent human/agent sign-off.
"""
import cmath, hashlib, json, math, pathlib, sys, csv
root=pathlib.Path(sys.argv[1])
def val(s):
    n,u=s.split();return float(n)*({'k':1e3,'m':1e-3,'µ':1e-6,'n':1e-9}.get(u[0],1))
max_error=0.; count=0; cases=0
for datapath in sorted(root.glob('*.dat')):
    name=datapath.stem
    if name not in ('low','high','band','divider','boundary-301') and not name.startswith('random-') and not name.startswith('v2-'):continue
    record=json.loads((root/(name+'.json')).read_text())
    req,result=record['request'],record['result']
    a=req['analysis']; approval=result['approval']
    assert approval==req['approval']
    assert hashlib.sha256((root/(name+'.cir')).read_bytes()).hexdigest()==approval['deckHash']
    parts=req['candidate']['project']['design_inputs']['components']
    resistors=[val(p['value']) for p in parts if p['type']=='resistor']
    caps=[val(p['value']) for p in parts if p['type']=='capacitor']
    inds=[val(p['value']) for p in parts if p['type']=='inductor']
    lines=datapath.read_text().strip().splitlines()
    assert lines[0].split()==approval['columns']
    raw=[list(map(float,line.split())) for line in lines[1:]]
    assert raw==result['table']
    assert len(raw)==approval['count']==len(result['data'])
    ni=int(approval['netMap'][a['inputNet']][1:]); no=int(approval['netMap'][a['outputNet']][1:])
    rows=list(csv.DictReader((root/(name+'.csv')).open()))
    assert len(rows)==len(raw)
    err=0.
    for i,(row,reported,exported) in enumerate(zip(raw,result['data'],rows)):
        f=row[0]; w=2*math.pi*f
        if a['sweep']=='lin': expected_f=a['startHz']+(a['stopHz']-a['startHz'])*i/(a['points']-1)
        elif a['sweep']=='oct': expected_f=a['startHz']*2**(i/a['pointsPerOctave'])
        else: expected_f=a['startHz']*10**(i/a['pointsPerDecade'])
        assert abs(f-expected_f)<=1e-10*expected_f
        vi=complex(*row[2*ni-1:2*ni+1]); vo=complex(*row[2*no-1:2*no+1])
        assert abs(vi-cmath.rect(a['magnitudeV'],math.radians(a['phaseDeg'])))<=1e-8
        h=vo/vi
        if name=='band':
            expected=resistors[0]/(resistors[0]+1j*w*inds[0]+1/(1j*w*caps[0]))
        elif name=='divider':
            expected=resistors[1]/sum(resistors)
        elif name=='high':
            expected=resistors[0]/(resistors[0]+1/(1j*w*caps[0]))
        else:
            expected=(1/(1j*w*caps[0]))/(resistors[0]+1/(1j*w*caps[0]))
        err=max(err,abs(h-expected))
        assert abs(complex(reported['transferReal'],reported['transferImag'])-h)<1e-12
        assert float(exported['frequencyHz'])==f
        assert abs(float(exported['gainDb'])-20*math.log10(abs(h)))<1e-10
        assert abs(float(exported['phaseDeg'])-math.degrees(cmath.phase(h)))<1e-9
    assert err<2e-8
    print(f'{name}: {len(raw)} complex samples; max error={err:.9g}')
    max_error=max(max_error,err);count+=len(raw);cases+=1
assert (cases,count) in ((17,617),(20,827))
if cases==20:
    d=json.loads((root/'v2-derived-estimates.json').read_text())
    assert d['performanceVerdict']=='NOT_TESTED'
    error=max(abs(s['groupDelaySecondsEstimate']-1e-4/(1+(2*math.pi*s['frequencyHz']*1e-4)**2)) for s in d['samples'] if s['groupDelaySecondsEstimate'] is not None)
    assert error<4e-8
    fc=1/(2*math.pi*1e-4); b=d['crossings'][0]
    assert b['lowerHz']<fc<b['upperHz'] and abs(b['interpolatedHz']-fc)<1
    print(f'Descriptive RC delay error {error:.9g} s; half-power bracket [{b["lowerHz"]},{b["upperHz"]}] Hz, exact {fc:.9g} Hz')
print(f'PASS: {cases} raw solver runs; {count} independently calculated complex comparisons; max error {max_error:.9g}')
