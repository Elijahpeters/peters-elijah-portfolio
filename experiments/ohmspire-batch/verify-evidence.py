"""Independent algorithm for offline evidence review, not reviewer sign-off."""
import hashlib,json,math,pathlib,sys
root=pathlib.Path(sys.argv[1]); total=0; maximum=0.0
for name in ('nested','mc','corners'):
    record=json.loads((root/f'{name}.json').read_text())
    p,r=record['plan'],record['result']
    axes=p['manifest']['spec']['axes']
    assert len(p['children'])==len(r['plots'])
    # Independent integer tolerance generation, not imported from implementation.
    if name=='nested':
        expected=[(a,b) for a in axes[0]['values'] for b in axes[1]['values']]
    else:
        ranges=[(900000000000,1100000000000),(80,120)]
        if name=='corners':
            expected=[(a,b) for a in ranges[0] for b in ranges[1]]
        else:
            x=p['manifest']['spec']['seed']; expected=[]
            for i in range(p['manifest']['runCount']):
                row=[]
                for lo,hi in ranges:
                    width=hi-lo; steps=min(width,1000); size=steps+1
                    while True:
                        x^=(x<<13)&0xffffffff;x^=x>>17;x^=(x<<5)&0xffffffff
                        value=x-1
                        if value<(0xffffffff//size)*size:
                            row.append(lo+width*(value%size)//steps);break
                expected.append(tuple(row))
    error=0.0
    for i,(c,plot,expectedValues) in enumerate(zip(p['children'],r['plots'],expected),1):
        assert c['id']==plot['id']==i
        assert tuple(v['nanoSI'] for v in c['values'])==expectedValues
        assert c['values']==plot['values']
        assert hashlib.sha256((root/f'{name}-{i}.cir').read_bytes()).hexdigest()==c['approval']['deckHash']
        lines=(root/f'{name}-{i}.dat').read_text().strip().splitlines()
        assert lines[0].split()==c['approval']['columns']
        data=[list(map(float,line.split())) for line in lines[1:]]
        assert data==plot['receipt']['table']
        res,cap=(v/1e9 for v in expectedValues)
        ni=int(c['approval']['netMap']['IN'][1:]);no=int(c['approval']['netMap']['OUT'][1:])
        for j,row in enumerate(data):
            f=row[0]
            a=c['analysis']; goal=a['startHz']*10**(j/a['pointsPerDecade'])
            assert abs(f-goal)<=1e-10*goal
            v=complex(*row[2*no-1:2*no+1])/complex(*row[2*ni-1:2*ni+1])
            ref=1/(1+2j*math.pi*f*res*cap)
            error=max(error,abs(v-ref));total+=1
        summary=r['summary']['points'][i-1]
        assert summary['id']==i
        assert math.isclose(summary['magnitude'],abs(1/(1+2j*math.pi*summary['frequencyHz']*res*cap)),rel_tol=1e-12)
    assert error<2e-8 and r['performanceVerdict']=='NOT_TESTED'
    print(f'{name}: {len(expected)} distinct executed runs, max raw complex error {error:.8g}')
    maximum=max(maximum,error)
assert total==558
print(f'PASS: {total} raw complex rows; max error {maximum:.8g}.')
