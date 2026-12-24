"""Verify raw saved fixtures independently of JavaScript planner and worker."""
import hashlib
from decimal import Decimal
import json
import math
from pathlib import Path
import sys

root = Path(sys.argv[1])
expected = {('series-r', n, 0) for n in [25,50,100,200,500]} | {
    ('parallel-rc', n, 5) for n in [25,50,100,200,500]
} | {('parallel-rc',500,10), ('parallel-rc',500,20)}
total = 0
voltage_max, current_max = 0.0, 0.0
for kind,n,seconds in sorted(expected):
    name = f'{kind}-{n}-{seconds}'
    raw = (root / f'{name}.dat').read_bytes()
    deck = (root / f'{name}.cir').read_bytes()
    rec = json.loads((root / f'{name}.json').read_text())
    assert hashlib.sha256(raw).hexdigest() == rec['rawHash']
    assert hashlib.sha256(deck).hexdigest() == rec['receipt']['deckHash']
    assert rec['status'] == 'DESCRIPTIVE_ONLY' and rec['performanceVerdict'] == 'NOT_TESTED'
    assert rec['receipt']['engineHash'] == '82a58eb5fc62c021bb5195ccde95ef0bdd4adc25923dc99e7aafbc67e909e018'
    parts = [line.split() for line in deck.decode().splitlines()[1:] if line[:1] in ('R','C','V')]
    assert len(parts) == n and len({line[0] for line in parts}) == n
    assert parts[0][:3] == ['VIN','vin','0']
    names,*data = [line.split() for line in raw.decode().strip().splitlines()]
    v_err,i_err = 0.0,0.0
    if kind == 'series-r':
        assert len(data) == 1 and len(names) == n+1
        resistors = parts[1:]
        assert len(resistors) == n-1
        assert all(r[0] == f'R{i+1}' and r[1] == ('vin' if i==0 else f'n{i}') and r[2] == ('0' if i==n-2 else f'n{i+1}') and r[3] == str(1000+i%7*100) for i,r in enumerate(resistors))
        assert names == ['vin','v(vin)']+[f'v(n{i})' for i in range(1,n-1)]+['i(vin)']
        values = [Decimal(v) for v in data[0]]
        rs = [Decimal(r[3]) for r in resistors]
        rt = sum(rs)
        expected_v = [Decimal(5)*sum(rs[i:])/rt for i in range(len(rs))]
        v_err = float(max(abs(a-b) for a,b in zip(values[1:-1],expected_v)))
        i_err = float(abs(values[-1]+Decimal(5)/rt))
        assert v_err < 1e-8 and i_err < 1e-10
    else:
        b=(n-1)//2
        extra = n-1-2*b
        assert parts[0][3:] == ['PWL(0','0','0.2','5',str(seconds+1),'5)']
        resistors, capacitors = parts[1:1+2*b:2],parts[2:1+2*b:2]
        assert all(r[:3] == [f'R{i+1}','vin',f'n{i+1}'] and r[3] == str(1000+100*(i%7)) for i,r in enumerate(resistors))
        assert all(c[:3] == [f'C{i+1}',f'n{i+1}','0'] and c[3] == str(250+100*(i%4))+'u' for i,c in enumerate(capacitors))
        if extra:
            assert parts[-1] == ['Rextra','vin','0','2000']
        rc=[float(r[3])*float(c[3][:-1])*1e-6 for r,c in zip(resistors,capacitors)]
        assert names[:2] == ['time','v(vin)'] and names[-1] == 'i(vin)'
        assert len(data)==1001
        for j,row in enumerate(data):
            t,vi,*voltages,ii=map(float,row)
            assert all(math.isfinite(v) for v in [t,vi,*voltages,ii])
            assert math.isclose(t,seconds*j/1000,rel_tol=1e-11,abs_tol=1e-11)
            vsource = min(5.,25.*t)
            def response(tau):
                if t<=.2:
                    return 25*(t-tau+tau*math.exp(-t/tau))
                return 5-25*tau*(1-math.exp(-.2/tau))*math.exp(-(t-.2)/tau)
            out=[response(tau) for tau in rc]
            v_err=max(v_err,abs(vi-vsource),*(abs(v-out[int(key[3:-1])-1]) for v,key in zip(voltages,names[2:-1])))
            expected_i = -sum((vsource-v)/float(r[3]) for r,v in zip(resistors,out))-extra*vsource/2000
            i_err=max(i_err,abs(ii-expected_i))
        assert v_err<.002 and i_err<.0002
    total += len(data)
    voltage_max=max(voltage_max,v_err); current_max=max(current_max,i_err)
    print(name,len(data),len(names),'V_error=',v_err,'I_error=',i_err)
print('PASS',len(expected),'raw fixture results;',total,'rows; max V/I errors',voltage_max,current_max)
