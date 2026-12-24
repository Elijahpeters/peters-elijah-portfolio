'use strict';
// Independent reader of the actual serialized candidate. Never calls the router
// and never uses data-wire to decide which two pins are electrically connected.
globalThis.createSchematicIntegrityGate = function createSchematicIntegrityGate(rawPolicy) {
  const policy=structuredClone(rawPolicy);
  const NS='http://www.w3.org/2000/svg';
  const G=50, MAX_TEXT=180000, MAX_EDGES=1400;
  const steps=[[G,0],[-G,0],[0,G],[0,-G]];
  const fail=(ok,reason)=>{if(!ok)throw new Error(reason)};
  const coordinate=p=>p.join(',');
  const xy=k=>k.split(',').map(Number);
  const plus=(a,b)=>a.map((n,i)=>n+b[i]);
  const difference=(a,b)=>a.map((n,i)=>n-b[i]);
  const same=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
  const pointText=(e,a,b)=>[number(e.getAttribute(a)),number(e.getAttribute(b))];
  const grid=p=>p.every(v=>Number.isInteger(v)&&v%G===0);
  const shape=(tag,attrs,txt='')=>{
    const n=document.createElementNS(NS,tag);
    for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));
    if(txt)n.textContent=txt;
    return n;
  };
  const {admit,stable}=globalThis.createSchematicGraphAdmission(policy.symbols);
  const sig=e=>[e.namespaceURI,e.localName,[...e.attributes].map(a=>[a.name,a.value]).sort(),
    [...e.childNodes].filter(n=>n.nodeType===1||(n.nodeType===3&&n.textContent.trim())).map(n=>n.nodeType===1?sig(n):n.textContent)];
  const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  function number(raw) {
    fail(raw!==null&&/^-?\d{1,5}$/.test(raw),'Malformed SVG coordinate');
    return Number(raw);
  }
  function attrs(el,names) {
    fail(el.namespaceURI===NS && el.attributes.length===names.length && names.every(n=>el.hasAttribute(n)), 'Unexpected SVG attributes');
  }
  function counts(e) {
    return e.querySelectorAll('*').length;
  }
  const parser = new DOMParser();
  function parse(svg) {
    fail(typeof svg==='string' && svg.length<=MAX_TEXT&&!svg.includes('<!')&&!svg.includes('<?'), 'SVG rejected by size/grammar limit');
    const root=parser.parseFromString(svg,'image/svg+xml').documentElement;
    fail(root.namespaceURI===NS&&root.localName==='svg'&&counts(root)<=2400,'Invalid SVG document');
    // Reject processing instructions, comments and any hidden text in primitive nodes.
    const walker=document.createTreeWalker(root,NodeFilter.SHOW_ALL);
    for(let n; (n=walker.nextNode());)
      fail(n.nodeType===1||n.nodeType===3&&(n.textContent.trim()===''||['title','desc','text'].includes(n.parentNode.localName)),
           'Unexpected SVG node');
    return root;
  }
  const boxOf=points=>[Math.min(...points.map(p=>p[0])),Math.min(...points.map(p=>p[1])),
    Math.max(...points.map(p=>p[0])),Math.max(...points.map(p=>p[1]))];
  const overlap=(a,b)=>a[0]<=b[2]&&b[0]<=a[2]&&a[1]<=b[3]&&b[1]<=a[3];
  const cornerPoints=([x,y,r,b])=>[[x,y],[x,b],[r,y],[r,b]];
  const within=([x,y],w,h)=>x>=0&&y>=0&&x<=w&&y<=h;
  const layoutMatrix=raw=>{
    const vals=raw.match(/^matrix\((-?[01]) (-?[01]) (-?[01]) (-?[01]) (\d{1,4}) (\d{1,4})\)$/);
    fail(vals,'Unverified symbol transform');
    const [a,b,c,d,x,y]=vals.slice(1).map(Number);
    fail(Math.abs(a*d-b*c)===1&&a*a+b*b===1&&c*c+d*d===1&&x%G===0&&y%G===0,
      'Non-orthogonal or off-grid symbol transform');
    const vector=([u,v])=>[a*u+c*v,b*u+d*v];
    return {at:p=>plus(vector(p),[x,y]),vector,matrix:[a,b,c,d,x,y]};
  };
  const shapes=Object.fromEntries(Object.entries(policy.symbols).map(([id,row])=>
    [id,[...parse('<svg xmlns="'+NS+'">'+row.art+'</svg>').children].map(sig)]));
  // Switch-type parts are drawn in the position they start the run in. The
  // expected artwork comes from the admitted value, never from the candidate.
  const stateShapes=Object.fromEntries(Object.entries(policy.symbols).filter(([,row])=>row.states).map(([id,row])=>
    [id,Object.fromEntries(Object.entries(row.states).map(([k,art])=>[k,[...parse('<svg xmlns="'+NS+'">'+art+'</svg>').children].map(sig)]))]));
  const symbolState=(type,value)=>
    type==='switch'&&/^(?:Closed|Opens at |Open \d)/.test(value)?'closed':
    (type==='pbno'||type==='pbnc')&&value==='Held'?'held':
    (type==='spdt'||type==='dpdt')&&value==='At B'?'B':null;
  async function verify(candidate, submitted) {
    // Snapshot before any await; a response must not replace the graph the
    // user generated, even if a substituted graph could validate by itself.
    const started=performance.now();
    fail(candidate&&typeof candidate==='object'&&Object.keys(candidate).every(k=>['svg','project','compile_ms'].includes(k)),
      'Not a schematic-only revision');
    const {svg,project}=structuredClone(candidate);
    const {circuit,design,layout}=admit(project);
    if(submitted)fail(stable(design)===stable(submitted.graph)&&stable(layout)===stable(submitted.layout),
      'Response differs from the submitted graph or layout');
    const root=parse(svg);
    attrs(root,['xmlns','class','viewBox','role','aria-label']);
    const [x,y,w,h]=root.getAttribute('viewBox').split(' ').map(number);
    fail(root.getAttribute('class')==='diagram shared-schematic'&&root.getAttribute('role')==='img'&&
      root.getAttribute('aria-label')===design.title&&x===0&&y===0&&w>=600&&w<=4800&&h>=600&&h<=4800&&grid([w,h])&&same([w,h],layout.sheet),
      'Unrecognized schematic viewport');
    const [title,desc,wires,symbols,labels,nodes,...other]=root.children;
    fail(other.length===0&&[title,desc,wires,symbols,labels,nodes].every(Boolean),'Invalid schematic layers');
    for(const [el,name] of [[title,'title'],[desc,'desc']]){
      attrs(el,[]); fail(el.localName===name&&el.childElementCount===0,'Invalid schematic description');
    }
    fail(title.textContent===design.title&&desc.textContent==='Electrical schematic. See the circuit project for exact pin and net mappings.',
         'Invalid schematic description');
    for(const [el,name,presentation] of [
      [wires,'ss-wires',{'fill':'none','stroke':'currentColor','stroke-width':'7','stroke-linecap':'round'}],
      [symbols,'ss-symbols',{'fill':'none','stroke':'currentColor','stroke-width':'7'}],
      [labels,'ss-labels',{'fill':'currentColor','font-family':'system-ui,sans-serif','font-size':'46'}],
      [nodes,'ss-nodes',{'fill':'currentColor'}],
    ]){
      attrs(el,['class',...Object.keys(presentation)]);
      fail(el.localName==='g'&&el.getAttribute('class')===name&&
        Object.entries(presentation).every(([n,v])=>el.getAttribute(n)===v),'Unexpected schematic rendering or layer');
    }
    const byRef=new Map(design.components.map(p=>[p.ref,p]));
    const partMap=new Map(circuit.components.map(p=>[p.reference,p]));
    const netOf=new Map();
    for(const net of circuit.nets) for(const p of net.connections) {
      const id=p.component_ref+'.'+p.pin_id;
      fail(!netOf.has(id),'Duplicate canonical pin');
      netOf.set(id,net.name);
    }
    const bodies=[],leads=[],pins=new Map(), refs=new Set(), pinByLabel=new Map();
    let noConnects=0;
    for(const el of symbols.children){
      attrs(el,['data-ref','data-kind','transform']);
      const ref=el.getAttribute('data-ref'), d=byRef.get(ref), c=partMap.get(ref);
      fail(el.localName==='g'&&d&&c&&!refs.has(ref)&&el.getAttribute('data-kind')===d.type,'Unexpected symbol instance');
      refs.add(ref);
      const sy=policy.symbols[d.type];
      const tr=layoutMatrix(el.getAttribute('transform'));
      const [px,py,angle,flip]=layout.placements[ref];
      const [a,b,k,e]=[[1,0,0,1],[0,1,-1,0],[-1,0,0,-1],[0,-1,1,0]][angle/90];
      fail(same(tr.matrix,[a,b,flip?-k:k,flip?-e:e,px,py]),'Symbol transform differs from the admitted placement');
      let expectedShapes=stateShapes[d.type]?.[symbolState(d.type,d.value)]??shapes[d.type];
      if((angle===90||angle===270)&&['vdc','vac','pulse'].includes(d.type)){
        // Derive expected compensation from the admitted placement and trusted
        // mark anchors, never from attributes in the candidate artwork.
        expectedShapes=expectedShapes.map(row=>{
          if(row[1]!=='text'||!['+','−'].includes(row[3][0]))return row;
          const [m,n,o,p]=tr.matrix;
          const trusted=Object.fromEntries(row[2]);
          const x=number(trusted.x), y=number(trusted.y);
          const transform='matrix('+[m,o,n,p,x-m*x-n*y,y-o*x-p*y].join(' ')+')';
          return [row[0],row[1],[...row[2],['transform',transform]].sort(),row[3]];
        });
      }
      fail(sy&&equal([...el.children].map(sig),expectedShapes),'Unverified symbol artwork or terminal primitive');
      const bound=boxOf(cornerPoints(sy.body).map(tr.at));
      fail(cornerPoints(bound).every(p=>within(p,w,h))&&!bodies.some(o=>overlap(bound,o.box)), 'Component body overlap or clipped artwork');
      bodies.push({ref,box:bound});
      const localPins=new Map(c.pins.map(p=>[p.pin_id,p]));
      for(const [role,{at,normal,lead,num}] of Object.entries(sy.pins)){
        const p=tr.at(at), p1=tr.at(lead), end=plus(p,tr.vector(normal)), identity=ref+'.'+num, k=coordinate(p);
        const expected=localPins.get(num);
        fail(expected?.name===role&&!expected.no_connect&&netOf.has(identity)&&!pins.has(k)&&grid(p)&&within(end,w,h),'Terminal identity, role or anchor mismatch');
        pins.set(k,{ref,role,num,identity,net:netOf.get(identity),end:coordinate(end)});
        pinByLabel.set(ref+'.'+role,{at:p,num});
        if(!same(p,p1))leads.push({ref,identity,box:boxOf([p,p1])});
        localPins.delete(num);
      }
      for(const [num,p] of localPins){
        fail(p.no_connect&&p.name==='NC'&&sy.omittedNC?.includes(num)&&!netOf.has(ref+'.'+num),
          'Unexpected or wired no-connect terminal');
        noConnects++;
      }
    }
    fail(refs.size===byRef.size&&pins.size===netOf.size,'Missing symbol or canonical terminal');
    for(const lead of leads) fail(!bodies.some(b=>b.ref!==lead.ref&&overlap(lead.box,b.box))&&
      !leads.some(other=>other.ref!==lead.ref&&overlap(lead.box,other.box)),'Component lead collision');

    // Endpoints are graph nodes, normalized to an exact 50-mil grid. Physical
    // 31-mil leads and a 19-mil semicircular hop yields an electrical edge only along its
    // continuous curved conductor; the perpendicular line is a separate net.
    fail(wires.childElementCount<=MAX_EDGES,'Wire count limit exceeded');
    const adjacent=new Map(),physical=[],jumpPoints=[],hopBoxes=[];
    function segment(p,q) {
      for(const t of [p,q])fail(grid(t)&&within(t,w,h),'Wire is off-grid or outside schematic');
      const a=coordinate(p),b=coordinate(q);
      if(!adjacent.has(a))adjacent.set(a,new Set());
      if(!adjacent.has(b))adjacent.set(b,new Set());
      fail(!adjacent.get(a).has(b),'Duplicate/overlapping wire');
      adjacent.get(a).add(b);adjacent.get(b).add(a);
    }
    for(const el of wires.children) {
      fail(el.childElementCount===0,'Nested wire primitive');
      if(el.localName==='line'){
        attrs(el,['x1','y1','x2','y2','data-wire']);
        const p=pointText(el,'x1','y1'), q=pointText(el,'x2','y2');
        fail(steps.some(d=>same(d,difference(q,p))),'Wire stopped short or has an unrecognized segment');
        segment(p,q);physical.push([p,q]);
      } else {
        fail(el.localName==='path','Unrecognized wire primitive');
        attrs(el,['d','data-wire','data-crossing']);
        const m=el.getAttribute('d').match(/^M(\d+) (\d+)L(\d+) (\d+)A19 19 0 0 ([01]) (\d+) (\d+)L(\d+) (\d+)$/);
        fail(m&&el.getAttribute('data-crossing')==='unjoined','Invalid crossing geometry');
        const nums=m.slice(1).map(Number);
        const p=nums.slice(0,2),u=nums.slice(2,4),sweep=nums[4],v=nums.slice(5,7),q=nums.slice(7,9);
        const d=difference(q,p).map(x=>x/100);
        fail((same(d,[1,0])||same(d,[0,1]))&&
          same(u,plus(p,d.map(x=>31*x)))&&same(v,plus(p,d.map(x=>69*x))),'Invalid crossing hop');
        const mid=plus(p,d.map(x=>50*x));
        const side=[d[1]*(sweep?19:-19),d[0]*(sweep?-19:19)];
        const box=boxOf([u,v,plus(mid,side)]).map((k,i)=>k+(i<2?-4:4));
        fail(cornerPoints(box).every(pt=>within(pt,w,h))&&
          !bodies.some(b=>overlap(box,b.box))&&!leads.some(b=>overlap(box,b.box)),
          'Crossing hop touches a symbol or pin lead');
        segment(p,q);physical.push([p,u],[v,q]);hopBoxes.push(box);jumpPoints.push({p,q,mid,d});
      }
    }
    for(const [p,q] of physical) {
      const rect=boxOf([p,q]);
      for(const b of bodies) if(overlap(rect,b.box)){
        const pin=pins.get(coordinate(p)), other=pins.get(coordinate(q));
        const allowed=pin&&pin.ref===b.ref&&pin.end===coordinate(q)||other&&other.ref===b.ref&&other.end===coordinate(p);
        fail(allowed,'Wire touches a component body');
      }
      for(const lead of leads) if(overlap(rect,lead.box)){
        const pin=pins.get(coordinate(p)), other=pins.get(coordinate(q));
        fail(pin?.identity===lead.identity&&pin.end===coordinate(q)||
          other?.identity===lead.identity&&other.end===coordinate(p),'Wire touches a component lead');
      }
    }
    const jumps=new Set();
    for(const {mid,d} of jumpPoints){
      const k=coordinate(mid), perpendicular=[d[1]*G,d[0]*G];
      const under=adjacent.get(k);
      fail(!pins.has(k)&&!jumps.has(k)&&under?.size===2&&
        under.has(coordinate(plus(mid,perpendicular)))&&under.has(coordinate(difference(mid,perpendicular))),
        'False or electrically ambiguous wire crossing');
      jumps.add(k);
    }
    // An unused relay or switch contact, or a 555 control pin, may be left bare when nothing
    // else is on its net, as on a real board. Every other pin needs its own wire.
    const openPins={relay:['NO','NC'],spdt:['A','B'],dpdt:['A1','B1','A2','B2'],ne555:['CTRL']}, bare=[];
    const alone=new Set(circuit.nets.filter(n=>n.connections.length===1&&n.name!==circuit.ground_net).map(n=>n.name));
    for(const [k,p] of pins){
      const neighbors=adjacent.get(k);
      if(!neighbors&&alone.has(p.net)&&openPins[byRef.get(p.ref)?.type]?.includes(p.role)){bare.push(p);continue;}
      fail(neighbors?.size===1&&neighbors.has(p.end),'Open or wrong contact at '+p.identity);
    }
    const dotPoints=new Set();
    for(const dot of nodes.children){
      attrs(dot,['cx','cy','r','data-join']);
      const p=pointText(dot,'cx','cy'),k=coordinate(p);
      fail(dot.localName==='circle'&&!dot.childElementCount&&dot.getAttribute('r')==='15'&&dot.getAttribute('data-join')==='true'&&
        !dotPoints.has(k)&&adjacent.get(k)?.size>=3&&!jumps.has(k),'False junction');
      dotPoints.add(k);
    }
    for(const [k,neighbors] of adjacent)fail(neighbors.size<3||dotPoints.has(k),'Missing junction');

    // Reconstruct geometrical islands and join only anchored, explicitly named
    // ports. The admitted graph supplies expected net membership, never a hint
    // used to traverse a wire or make an open disappear.
    const islands=[],islandAt=new Map();
    for(const k of adjacent.keys()) if(!islandAt.has(k)){
      const i=islands.length, todo=[k], terminals=[];
      islandAt.set(k,i);
      for(let j=0;j<todo.length;j++){
        const p=todo[j];if(pins.has(p))terminals.push(pins.get(p));
        for(const n of adjacent.get(p))if(!islandAt.has(n)){islandAt.set(n,i);todo.push(n)}
      }
      islands.push(terminals);
    }
    const marked=new Map(),owners=new Map(),seenLabels=new Set(),labelRects=[],labelContact=new Set();
    const canvas=document.createElement('canvas').getContext('2d');
    fail(canvas,'Browser text measurement unavailable');
    function labelBox(t,weight,large=false) {
      const p=pointText(t,'x','y'),txt=t.textContent;
      fail(within(p,w,h)&&txt.length>0&&txt.length<=40&&!t.childElementCount,'Invalid text geometry');
      canvas.font=weight+' 46px system-ui';
      const metrics=canvas.measureText(txt);
      const rect=[p[0],p[1]-39,p[0]+Math.ceil(metrics.width),p[1]+(large?10:8)];
      fail(cornerPoints(rect).every(q=>within(q,w,h))&&
        !bodies.some(b=>overlap(rect,b.box))&&!leads.some(b=>overlap(rect,b.box))&&
        !physical.some(([u,v])=>overlap(rect,boxOf([u,v])))&&!hopBoxes.some(box=>overlap(rect,box))&&!labelRects.some(b=>overlap(rect,b)),
        'Label overlaps symbol, wire, or other text: '+txt);
      labelRects.push(rect);
    }
    function validateLabel(group,id,contents,identity=id){
      attrs(group,['data-label']);
      fail(group.localName==='g'&&group.getAttribute('data-label')===id&&!seenLabels.has(identity)&&
        group.childElementCount===contents.length,'Invalid component/port label');
      seenLabels.add(identity);
      [...group.children].forEach((t,i)=>{
        attrs(t,i===0?['x','y']:['x','y','class']);
        fail(t.localName==='text'&&t.textContent===contents[i]&&(i===0||t.getAttribute('class')==='ss-value'),'Incorrect schematic label/value');
        labelBox(t,i===0?650:490,Boolean(i));
      });
    }
    for(const label of labels.children){
      if(label.hasAttribute('data-net-anchor')){
        attrs(label,['data-net-anchor']);
        const p=label.getAttribute('data-net-anchor').split(' ').map(number),k=coordinate(p), i=islandAt.get(k);
        const group=label.firstElementChild, id=group?.getAttribute('data-label');
        const name=id?.slice(1);
        fail(label.localName==='g'&&label.childElementCount===1&&p.length===2&&id?.startsWith('@')&&i!==undefined&&
          !pins.has(k)&&!jumps.has(k)&&circuit.nets.some(n=>n.name===name)&&!labelContact.has(k),'Invalid net-label anchor');
        const text=group.firstElementChild,human=text?.textContent;
        const offset=difference(pointText(text,'x','y'),p);
        fail((human===name||name==='IN'&&human==='VIN'||name==='OUT'&&human==='VOUT')&&offset[0]===12&&[-12,52].includes(offset[1]),
             'Incorrect or unattached net-label text');
        validateLabel(group,id,[human],id+' at '+k);
        const previous=marked.get(i);
        fail(!previous||previous===name,'Two different labels on one conductor');
        marked.set(i,name);labelContact.add(k);
      } else {
        const id=label.getAttribute('data-label')||'';
        if(id.includes('.')){
          const pin=pinByLabel.get(id);
          fail(pin&&/\.(VCC|GND)$/.test(id),'Unknown terminal label');
          const nearby=pointText(label.firstElementChild,'x','y');
          fail(difference(nearby,pin.at).every(d=>Math.abs(d)<=260),'Terminal label detached from contact');
          validateLabel(label,id,[id.split('.')[1]+' '+pin.num]);
        } else {
          const part=byRef.get(id);
          fail(part&&part.type!=='ground','Unknown component label');
          validateLabel(label,id,[id,part.value]);
        }
      }
    }
    for(const [ref,d] of byRef) {
      if(d.type!=='ground')fail(seenLabels.has(ref),'Missing component label');
      if(['and','or','nand','nor','xor','not','schmitt'].includes(d.type)) for(const pin of ['VCC','GND'])fail(seenLabels.has(ref+'.'+pin),'Missing logic power terminal label');
    }
    for(const [k,neighbors] of adjacent)fail(neighbors.size>=2||pins.has(k)||labelContact.has(k),'Dangling wire endpoint');
    const resolved=new Map();
    for(let i=0;i<islands.length;i++){
      const terminalList=islands[i], declared=marked.get(i);
      const expected=new Set(terminalList.map(p=>p.net));
      fail(expected.size===1&&(!declared||expected.has(declared)),'Short, unanchored island or mislabeled conductor');
      const net=[...expected][0];
      if(!owners.has(net))owners.set(net,i);
      // Each ground symbol is its own island on the 0 V node, like a ground in any SPICE editor.
      else{
        const grounded=j=>islands[j].some(t=>byRef.get(t.ref)?.type==='ground');
        fail(declared===net&&marked.get(owners.get(net))===net||net===circuit.ground_net&&grounded(i)&&grounded(owners.get(net)),'Unintended open between geometrical islands');
      }
      if(!resolved.has(net))resolved.set(net,[]);
      resolved.get(net).push(...terminalList.map(p=>p.identity));
    }
    for(const p of bare){fail(!resolved.has(p.net),'Unused pin shares a net');resolved.set(p.net,[p.identity]);}
    fail(resolved.size===circuit.nets.length,'A canonical net did not resolve');
    for(const n of circuit.nets){
      const expected=n.connections.map(x=>x.component_ref+'.'+x.pin_id).sort();
      fail(equal(expected,resolved.get(n.name).sort()),'Incorrect physical pin membership');
    }
    const doc=stable({project,svg,model:null,deck:null});
    const revision=[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(doc)))]
      .map(u=>u.toString(16).padStart(2,'0')).join('');
    return Object.freeze({svg,project,revision,root,
      evidence:{elapsedMs:performance.now()-started,terminals:pins.size,nets:resolved.size,joins:dotPoints.size,
        crossings:jumps.size,labels:labelContact.size,noConnects,elements:counts(root),svgBytes:new TextEncoder().encode(svg).length,
        actualNets:Object.fromEntries([...resolved].map(([k,v])=>[k,v.slice().sort()]))}});
  }
  return Object.freeze({verify});
};
