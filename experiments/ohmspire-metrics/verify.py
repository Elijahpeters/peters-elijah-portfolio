"""Independent analytical cross-check of saved observed results, not a universal
uncertainty certificate. No production qualification; no frozen benchmark."""
import json, hashlib, pathlib, sys, math
root=pathlib.Path(sys.argv[1])
def load(name):
    x=json.loads((root/(name+'.json')).read_text())
    assert hashlib.sha256((root/(name+'.cir')).read_bytes()).hexdigest()==x['expected']['deckHash']
    r=x['receipt']; expected=x['expected']
    assert all(r[k]==v for k,v in expected.items())
    p=r['probe']; t=p['time']
    assert len(t)>=2 and all(b>a for a,b in zip(t,t[1:]))
    if x['expectedProbeDeckHash']:
        assert hashlib.sha256((root/(name+'-expected-probe.cir')).read_bytes()).hexdigest()==x['expectedProbeDeckHash']
        # The upstream receipt DOES NOT prove exact secondary probe execution.
        assert 'probeDeckHash' not in r
    return x['output'],len(t)
d,n=load('divider')
p=25/3000
assert abs(d['output']['inputW']-p)<1e-10
assert abs(d['output']['outputW']-(5/3000)**2*2000)<1e-10
assert abs(d['output']['fraction']-2/3)<1e-10
print(f'divider {n} samples; signed DC resistive analytical comparison; input {d["output"]["inputW"]:.15g} W, output {d["output"]["outputW"]:.15g} W')
rc,n=load('rc')
a,b=.001,.004; tau=.001
mean=5*(1-tau/(b-a)*(math.exp(-a/tau)-math.exp(-b/tau)))
rms=5*math.sqrt(1-2*tau/(b-a)*(math.exp(-a/tau)-math.exp(-b/tau))+tau/(2*(b-a))*(math.exp(-2*a/tau)-math.exp(-2*b/tau)))
rise=tau*math.log(9)
errs=[abs(rc['avg']['value']-mean),abs(rc['rms']['value']-rms),abs(rc['rise']['value']-rise)]
assert errs[0]<.01 and errs[1]<.01 and errs[2]<1e-5
print(f'RC {n} samples; absolute errors average={errs[0]:.12g} V RMS={errs[1]:.12g} V rise={errs[2]:.12g} s')
rl,n=load('rl')
a,b=.00002,.00008;tau=.00047/39;i=6/39
avg=39*i*i*(1-2*tau/(b-a)*(math.exp(-a/tau)-math.exp(-b/tau))+tau/(2*(b-a))*(math.exp(-2*a/tau)-math.exp(-2*b/tau)))
assert abs(rl['power']['absorbedAverageW']-avg)<.001
assert rl['power']['probeDeckBinding']=='NOT_AVAILABLE_IN_EXISTING_RECEIPT'
print(f'RL {n} samples; average-power absolute error {abs(rl["power"]["absorbedAverageW"]-avg):.12g} W; secondary receipt remains unbound')
sine,n=load('sine')
refs={'frequency':1000,'ripplePeriodic':4,'rms':math.sqrt(2),'average':0}
for v in sine['results']:
    assert v['performanceVerdict']=='NOT_TESTED'
    assert abs(v['value']-refs[v['kind']])<(.02 if v['kind']!='frequency' else 1)
assert abs(sine['power']['absorbedAverageW']-.002)<2e-5
print(f'sine {n} samples; observed frequency, cycle excursion, RMS, signed power compared to ideal analytic values')
ac=json.loads((root/'ac-lowpass.json').read_text())
assert hashlib.sha256((root/'ac-lowpass.cir').read_bytes()).hexdigest()==ac['req']['approval']['deckHash']
cut=1/(2*math.pi*1e-4)
assert abs(ac['cutoff']['value']-cut)<1
er=0
for row in ac['delay']['segments']:
    a,b=row['fromHz'],row['toHz']
    ref=(math.atan(2*math.pi*b*1e-4)-math.atan(2*math.pi*a*1e-4))/(2*math.pi*(b-a))
    er=max(er,abs(ref-row['delayS']))
assert er<1e-12
print(f'AC {len(ac["result"]["data"])} points; cutoff error {abs(ac["cutoff"]["value"]-cut):.12g} Hz; maximum interval delay error {er:.12g} s')
rev,n=load('divider-reversed')
assert abs(rev['v']+10/3)<1e-10 and abs(rev['i']+5/3000)<1e-10
assert abs(rev['power']['absorbedAverageW']-(5/3000)**2*2000)<1e-10
print(f'reversed terminal {n} samples; voltage/current signs and absorbed power match')
print('All 6 fixture computations corroborated against analytical references; experimental only.')
