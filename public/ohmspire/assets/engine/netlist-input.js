'use strict';
// Turns a pasted SPICE-style netlist, or a circuit graph without a layout, into
// the Studio's circuit graph. Nothing is guessed: a line Studio can't represent
// is refused with the reason, and the drawing and simulation gates still run.
{
const ident = /^[A-Za-z][A-Za-z0-9_]{0,23}$/;
const suffix = {f: 1e-15, p: 1e-12, n: 1e-9, u: 1e-6, 'µ': 1e-6, m: 1e-3, k: 1e3, meg: 1e6, g: 1e9, t: 1e12};
function number(text) {
  const m = String(text).trim().toLowerCase().match(/^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(meg|[fpnuµmkgt])?[a-zω]*$/);
  if (!m) return null;
  const n = Number(m[1]) * (m[2] ? suffix[m[2]] : 1);
  return Number.isFinite(n) ? n : null;
}
// Studio value text uses one of a few SI prefixes per part type.
const prefixes = {resistor: [['k', 1e3], ['', 1]], capacitor: [['mF', 1e-3], ['µF', 1e-6], ['nF', 1e-9]],
  inductor: [['H', 1], ['mH', 1e-3], ['µH', 1e-6]], vdc: [['V', 1], ['mV', 1e-3]], isrc: [['A', 1], ['mA', 1e-3], ['µA', 1e-6]]};
const tidy = n => String(Number(n.toPrecision(6)));
function format(type, n) {
  if (!(n > 0) && !(type === 'vdc' && n === 0)) return null;
  const rows = prefixes[type];
  let pick = rows[rows.length - 1];
  for (const row of rows) if (Math.abs(n) >= row[1]) { pick = row; break; }
  if (type === 'resistor') pick = n >= 1e3 ? ['k', 1e3] : ['', 1];
  const unit = type === 'resistor' ? pick[0] + 'Ω' : pick[0];
  const text = tidy(n / pick[1]);
  return /e/.test(text) ? null : text + ' ' + unit;
}
function netName(raw, names) {
  const t = String(raw).trim();
  if (/^(0|gnd|ground|vss)$/i.test(t)) return '0';
  if (names.has(t)) return names.get(t);
  let n = t.toUpperCase().replace(/[^A-Z0-9_]/g, '_');
  if (!/^[A-Z]/.test(n)) n = 'N' + n;
  n = n.slice(0, 24);
  if (n === 'SCHEMATIC_RETURN' || n === 'GND') n = 'N_' + n.slice(0, 20);
  let k = n, i = 2;
  while ([...names.values()].includes(k)) k = (n.slice(0, 21) + '_' + i++);
  names.set(t, k);
  return k;
}
function refName(raw, used) {
  const ref = raw, key = ref.toUpperCase();
  if (!ident.test(ref)||key==='SCHEMATIC_RETURN'||key==='CONSTRUCTOR') throw Error('Invalid part name “' + raw + '”. Use letters, digits and underscores (up to 24 characters)');
  if (used.has(key)) throw Error('The part name ' + ref + ' is used more than once');
  used.add(key);
  return ref;
}
// Joins SPICE continuation lines and drops comments.
function lines(text) {
  const out = [];
  String(text).split(/\r?\n/).forEach((raw, i) => {
    const line = raw.replace(/[;$].*$/, '').trim();
    if (!line || line.startsWith('*')) return;
    if (line.startsWith('+') && out.length) out.at(-1).text += ' ' + line.slice(1);
    else out.push({text: line, line: i + 1});
  });
  return out;
}
const nodeToken=/^[a-z0-9_][\w.:-]*$/i;
// A missing SPICE title must not silently turn an unsupported device into
// a title. Refuse device-like ambiguity and allow an explicit .title escape.
function ambiguousUnsupportedFirstDevice(words) {
  const [ref,...args]=words, kind=ref[0]?.toLowerCase();
  if(!ident.test(ref)||!['b','e','f','g','h','s','w','x'].includes(kind))return false;
  // A conventional numbered device ref is ambiguous even if malformed.
  if(/^[a-z][a-z_]*\d[a-z0-9_]*$/i.test(ref))return true;
  // For unnumbered names, look for device-specific terminal/operator
  // shape. Do not refuse ordinary titles merely because their first letter
  // happens to match an unsupported SPICE designator.
  const term=n=>args.length>=n&&args.slice(0,n).every(w=>nodeToken.test(w));
  if(kind==='x')return term(2)&&args.length>=3;
  if(kind==='b')return term(2)&&/^[vi]\s*=/i.test(args.slice(2).join(' '));
  if(kind==='e'||kind==='g')return term(4)&&args.length>=5&&number(args[4])!==null||
    term(2)&&/^(?:value|poly|table|laplace)\s*(?:=|\(|\s)/i.test(args.slice(2).join(' '));
  if(kind==='f'||kind==='h')return term(2)&&args.length>=4&&/^[vV]\w+$/.test(args[2])&&number(args[3])!==null;
  if(kind==='s')return term(4)&&args.length>=5&&ident.test(args[4]);
  return term(2)&&args.length>=4&&/^[vV]\w+$/.test(args[2])&&ident.test(args[3]);
}
function hasSpiceShape(line) {
  const [ref,...words]=line.split(/\s+/);
  if (!ident.test(ref)) return false;
  const kind=ref[0].toLowerCase();
  const pins=kind==='m'||kind==='q'||kind==='j'?3:2;
  if (words.length <= pins || !words.slice(0,pins).every(w=>nodeToken.test(w))) return false;
  const t=words.slice(pins).join(' ');
  if ('rcl'.includes(kind)) return words.length===3 && number(t)!==null;
  if (kind==='i') return /^(?:dc\s+)?\S+$/i.test(t)&&number(t.replace(/^dc\s+/i,''))!==null;
  if (kind==='v') return /^(?:pulse|sin)\s*\(/i.test(t) || /^(?:dc\s+)?\S+$/i.test(t)&&number(t.replace(/^dc\s+/i,''))!==null;
  if (kind==='q'||kind==='d'||kind==='m'||kind==='j') return words.length<=pins+2 && /^[a-z_][\w.-]*$/i.test(words.at(-1));
  return false;
}
function looksLikeNetlist(text) {
  const rows=lines(text);
  const candidates=rows.filter(r=>hasSpiceShape(r.text));
  return candidates.length>=2 && rows.filter((r,i)=>!(i===0||r.text.startsWith('.')||hasSpiceShape(r.text))).length===0;
}
function parseNetlist(text, title = 'Pasted netlist') {
  const numbered = lines(text), rows = numbered.map(r=>r.text);
  const names = new Map(), used = new Set(), components = [], models = new Map();
  const notes = [];
  let tranUs;
  const fitted={ '1n4148':['diode','1N4148'],'1n5819':['schottky','1N5819'],bat54:['schottky','BAT54'],'2n3904':['npn','2N3904'],bc547b:['npn','BC547B'],
    '2n3906':['pnp','2N3906'],bc557b:['pnp','BC557B'],'2n5457':['njfet','2N5457'],j113:['njfet','J113'] };
  function modelFor(ref,model,genericTypes){
    if(!model)throw Error(ref+' needs a model name');
    if(models.has(model))throw Error(ref+' uses a custom .model ('+model+'). Studio can’t simulate that model and won’t replace it with a generic one');
    if(Object.hasOwn(fitted,model)&&genericTypes.includes(fitted[model][0]))return fitted[model];
    const generic={dgen:'diode',dsch:'schottky',dled:'led',qnpn:'npn',qpnp:'pnp',mngen:'nmos',mpgen:'pmos',jngen:'njfet',jpgen:'pjfet'};
    if(Object.hasOwn(generic,model)&&genericTypes.includes(generic[model]))return [generic[model]];
    throw Error(ref+' requests model “'+model+'”, which Studio can’t simulate. No generic model was substituted');
  }
  for (const l of rows) {
    const m = l.match(/^\.model\s+(\S+)\s+([a-z]+)/i);
    if (m) models.set(m[1].toLowerCase(), m[2].toLowerCase());
  }
  let first = true;
  for (const [row,l] of rows.entries()) {
    try {
    const words = l.split(/\s+/), head = words[0], kind = head[0].toLowerCase();
    if (head.startsWith('.')) {
      if (/^\.title$/i.test(head)) title = words.slice(1).join(' ');
      else if (/^\.(model|end|tran|op|ac|dc|options?|save|print|plot|probe|ic)$/i.test(head)) {
        if (/^\.tran$/i.test(head)) {
          // .tran TSTEP TSTOP: Studio keeps the stop time when it can run it.
          const stop = number(words[2] ?? ''), us = stop === null ? null : Math.round(stop * 1e6);
          if (us !== null && Math.abs(stop*1e6-us)<1e-8 && us >= 20 && us <= 5000000) tranUs = us;
          else notes.push('Studio couldn’t use the .tran stop time, so it chooses its own time window.');
          notes.push('Studio chooses its own time step'+(words.length>3?' and does not use the extra .tran arguments':'')+'.');
        } else if (/^\.(ac|dc|op)$/i.test(head)) notes.push('Studio runs a transient analysis, so ' + head.toLowerCase() + ' is not used.');
        else if(!/^\.(model|end)$/i.test(head)) notes.push('Studio does not use '+head.toLowerCase()+' from this file.');
      } else throw Error('Studio can’t use the ' + head + ' line yet');
      first = false;
      continue;
    }
    // SPICE puts a title on the first line, but people often leave it out. A
    // real first part shares a node with some other line; a title does not.
    const pinCount = {q: 3, m: 3, j: 3}[kind] ?? 2;
    const others = new Set(rows.filter(r => r !== l).flatMap(r => r.split(/\s+/).slice(1)).map(w => w.toLowerCase()));
    const isPart = /^[rclvdqmij]/i.test(head) && words.length >= 3 && (/\d/.test(head) || head.length <= 5) &&
      words.slice(1, 1 + pinCount).some(w => !/^(0|gnd)$/i.test(w) && others.has(w.toLowerCase()));
    const deviceRef=/^[rclvdqmij][a-z_]*\d[a-z0-9_]*$/i.test(head);
    const nodesPresent=words.length>pinCount && words.slice(1,1+pinCount).every(w=>nodeToken.test(w));
    if(first&&ambiguousUnsupportedFirstDevice(words))
      throw Error('Studio can’t distinguish the first unsupported device “'+head+'” from a title. Use an explicit .title line; unsupported devices cannot be omitted.');
    if (first && !hasSpiceShape(l) && !(isPart&&nodesPresent) && !deviceRef) {
      if (rows.length>1 && numbered[row+1].text.startsWith('+')) throw Error('A continuation needs a preceding component');
      title = l; first = false; continue;
    }
    first = false;
    if (!/^[rclvdqmij]/i.test(head)) throw Error('Studio can’t draw the part “' + head + '” yet. It supports R, C, L, V, I (DC), D, Q, M (MOSFET) and J (JFET)');
    if (!nodesPresent) throw Error('Check the node connections on '+head);
    const ref = refName(head, used), n = i => netName(words[i] ?? '', names);
    if (kind === 'i') {
      // SPICE current flows from n+ through the source to n-, so it leaves at n-.
      const rest = words.slice(3).join(' ');
      if (/[()]/.test(rest)) throw Error('Studio runs DC current sources only (' + head + ')');
      const amps = number(rest.replace(/^dc\s+/i, '').split(/\s+/)[0] ?? '');
      const value = amps !== null && amps >= 1e-6 && amps <= 1 ? format('isrc', amps) : null;
      if (!value) throw Error(head + ' needs a DC current from 1 µA to 1 A');
      components.push({ref, type: 'isrc', value, pins: {P: n(2), N: n(1)}});
    } else if (kind === 'r' || kind === 'c' || kind === 'l') {
      const type = {r: 'resistor', c: 'capacitor', l: 'inductor'}[kind];
      const value = format(type, number(words[3] ?? ''));
      if (!value) throw Error('Studio couldn’t read the value of ' + head);
      components.push({ref, type, value, pins: {one: n(1), two: n(2)}});
    } else if (kind === 'v') {
      const rest = words.slice(3).join(' ');
      const sin = rest.match(/sin\s*\(\s*([^\s)]+)\s+([^\s)]+)(?:\s+([^\s)]+))?/i);
      const pulse = rest.match(/pulse\s*\(\s*(\S+)\s+([^\s)]+)((?:\s+[^\s)]+){0,5})/i);
      if (sin) {
        const amp = number(sin[2]), offset = number(sin[1]) ?? 0, freq = number(sin[3] ?? '');
        if (!(amp > 0) || offset !== 0) throw Error('Studio supports a sine source centred on 0 V for ' + head);
        const value = amp < 1 ? tidy(amp * 1e3) + ' mV peak' : tidy(amp) + ' V peak';
        const hz = freq ? Math.round(freq) : null;
        const part = {ref, type: 'vac', value, pins: {P: n(1), N: n(2)}};
        if (hz !== null && Math.abs(freq - hz) < 1e-6 * freq && hz >= 10 && hz <= 10000) part.sineHz = hz;
        else if (freq) notes.push(head + ' runs at ' + (amp < 1 ? '1 kHz' : '50 Hz') + ' in Studio, because ' + tidy(freq) + ' Hz is outside the 10 Hz to 10 kHz it can run.');
        components.push(part);
      } else if (pulse) {
        const low = number(pulse[1]), high = number(pulse[2]);
        if (low === null || low < 0 || !(low < high) || high < 1 || high > 15 || [low,high].some(v=>Number(v.toFixed(3))!==v)) throw Error('Studio needs pulse levels 0 V ≤ low < high ≤ 15 V, high at least 1 V, for ' + head);
        // PULSE(V1 V2 TD TR TF PW PER): keep each time Studio can run, and say which it couldn't.
        const times = (pulse[3] ?? '').trim().split(/\s+/).filter(Boolean).map(number);
        const part = {ref, type: 'pulse', value: tidy(low) + ' to ' + tidy(high) + ' V', pins: {P: n(1), N: n(2)}};
        const us = x => x === null || x === undefined ? null : Math.round(x * 1e6);
        const [td, tr, tf, pw, per] = times.map(us);
        const skipped = [];
        if (pw !== null && pw !== undefined) { if (pw >= 100 && pw <= 50000) part.pulseHighUs = pw; else skipped.push('high time'); }
        if (per !== null && per !== undefined) { if (per >= 101 && per <= 100000 && (part.pulseHighUs ?? Math.floor(per / 2)) < per) part.pulsePeriodUs = per; else skipped.push('period'); }
        for (const [k, v, label] of [['pulseRiseUs', tr, 'rise time'], ['pulseFallUs', tf, 'fall time']]) {
          if (v === null || v === undefined || v === 0) continue;
          if (v >= 1 && v <= 100000) part[k] = v; else skipped.push(label);
        }
        if (part.pulsePeriodUs !== undefined && (part.pulseHighUs ?? Math.floor(part.pulsePeriodUs / 2)) + (part.pulseRiseUs ?? .1) + (part.pulseFallUs ?? .1) >= part.pulsePeriodUs) {
          delete part.pulseRiseUs; delete part.pulseFallUs; skipped.push('edge times');
        }
        if (td !== null && td !== undefined && (part.pulseHighUs !== undefined || part.pulsePeriodUs !== undefined)) { if (td >= 0 && td <= 100000) part.pulseDelayUs = td; else skipped.push('delay'); }
        if (!times.length) notes.push(head + ' uses Studio’s own pulse timing.');
        else if (skipped.length) notes.push(head + ' keeps Studio’s own ' + skipped.join(', ') + ', because the netlist value is outside what Studio can run.');
        components.push(part);
      } else {
        const v = number(rest.replace(/^dc\s+/i, '').split(/\s+/)[0] ?? '');
        if (v === null || v < 0) throw Error('Studio couldn’t read the DC value of ' + head + ' (it needs a positive value)');
        const value = format('vdc', v);
        if (!value) throw Error('Studio couldn’t read the DC value of ' + head);
        components.push({ref, type: 'vdc', value, pins: {P: n(1), N: n(2)}});
      }
    } else if (kind === 'd') {
      if(words.length!==4)throw Error(head+' has diode settings Studio can’t preserve');
      // Studio's generic Zener is named by its voltage: DZ5V1 is 5.1 V, DZ12 is 12 V.
      const zener=/^dz(\d{1,2})(?:v(\d{1,2}))?$/.exec(words[3].toLowerCase());
      if(zener&&!models.has(words[3].toLowerCase())){
        const volts=Number(zener[1]+(zener[2]?'.'+zener[2]:''));
        if(volts<1.8||volts>30)throw Error(head+' needs a Zener voltage from 1.8 to 30 V');
        components.push({ref,type:'zener',value:volts+' V Zener',pins:{A:n(1),K:n(2)}});
      }else if(Object.hasOwn(({'1n4733a':[5.1,'1N4733A'],'1n4742a':[12,'1N4742A'],'bzx79c3v3':[3.3,'BZX79C3V3'],'bzx79c4v7':[4.7,'BZX79C4V7'],'bzx79c5v1':[5.1,'BZX79C5V1'],'bzx79c5v6':[5.6,'BZX79C5V6'],'bzx79c6v2':[6.2,'BZX79C6V2'],'bzx79c9v1':[9.1,'BZX79C9V1'],'bzx79c12':[12,'BZX79C12'],'bzx79c15':[15,'BZX79C15']}),words[3].toLowerCase())&&!models.has(words[3].toLowerCase())){
        const [volts,modelPart]=({'1n4733a':[5.1,'1N4733A'],'1n4742a':[12,'1N4742A'],'bzx79c3v3':[3.3,'BZX79C3V3'],'bzx79c4v7':[4.7,'BZX79C4V7'],'bzx79c5v1':[5.1,'BZX79C5V1'],'bzx79c5v6':[5.6,'BZX79C5V6'],'bzx79c6v2':[6.2,'BZX79C6V2'],'bzx79c9v1':[9.1,'BZX79C9V1'],'bzx79c12':[12,'BZX79C12'],'bzx79c15':[15,'BZX79C15']})[words[3].toLowerCase()];
        components.push({ref,type:'zener',value:volts+' V Zener',pins:{A:n(1),K:n(2)},modelPart});
      }else{
      const [type,modelPart]=modelFor(head,words[3].toLowerCase(),['diode','schottky','led']);
      components.push({ref,type,value:type==='schottky'?'Schottky':type==='led'?'LED':'Silicon diode',pins:{A:n(1),K:n(2)},...(modelPart&&{modelPart})});
      }
    } else if (kind === 'q') {
      if(words.length!==5)throw Error(head+' has BJT settings Studio can’t preserve');
      const model=words[4].toLowerCase();
      const [type,modelPart]=modelFor(head,model,['npn','pnp']);
      components.push({ref,type,value:type==='pnp'?'PNP BJT':'NPN BJT',pins:{C:n(1),B:n(2),E:n(3)},...(modelPart&&{modelPart})});
    } else if (kind === 'j') {
      if(words.length!==5)throw Error(head+' has JFET settings Studio can’t preserve');
      const [type,modelPart]=modelFor(head,words[4].toLowerCase(),['njfet','pjfet']);
      components.push({ref,type,value:type==='pjfet'?'P-channel JFET':'N-channel JFET',pins:{D:n(1),G:n(2),S:n(3)},...(modelPart&&{modelPart})});
    } else if (kind === 'm') {
      if(![5,6].includes(words.length))throw Error(head+' has MOSFET settings Studio can’t preserve');
      const model=words.at(-1).toLowerCase();
      if(words.length===6&&words[4].toLowerCase()!==words[3].toLowerCase())throw Error(head+' has a separate body connection that Studio can’t preserve');
      const [type]=modelFor(head,model,['pmos','nmos']);
      components.push({ref,type,value:type==='pmos'?'P-channel MOSFET':'N-channel MOSFET',pins:{D:n(1),G:n(2),S:n(3)}});
    }
    } catch(err) { throw Error('Line '+numbered[row].line+': '+err.message); }
  }
  const graph = finish(title, components);
  if (tranUs !== undefined) graph.transientStopUs = tranUs;
  return {graph, notes};
}
function finish(title, components) {
  if (components.length < 2) throw Error('A circuit needs at least two parts');
  const used = new Set(components.map(p => p.ref.toUpperCase()));
  if (!components.some(p => p.type === 'ground')) {
    let ref = 'GND', i = 2;
    while (used.has(ref)) ref = 'GND' + i++;
    components.push({ref, type: 'ground', value: '0 V', pins: {REF: '0'}});
  }
  const clean = String(title).replace(/[^A-Za-z0-9 ()/.,+'_-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  return {schema: 1, title: /^[A-Za-z0-9]/.test(clean) ? clean : 'Pasted circuit', mode: 'schematic-only', components};
}
// A circuit graph with no layout (for example from a design assistant).
function parseGraph(value) {
  const graph = value?.graph ?? (value?.format==='ohmspire-schematic-project-v1'?value.design_inputs:value);
  if(!graph||!Array.isArray(graph.components))throw Error('Use a JSON object with a components array. Try the JSON divider example for the format');
  if(graph.schema!==undefined&&graph.schema!==1)throw Error('Use circuit graph schema 1');
  if(graph.components.length<2||graph.components.length>24)throw Error('Include between 2 and 24 parts');
  const pins={vdc:['P','N'],vac:['P','N'],pulse:['P','N'],resistor:['one','two'],capacitor:['one','two'],inductor:['one','two'],
   ground:['REF'],diode:['A','K'],schottky:['A','K'],npn:['C','B','E'],nmos:['D','G','S'],pmos:['D','G','S'],motor:['P','N'],and:['A','B','Y','VCC','GND'],or:['A','B','Y','VCC','GND'],nand:['A','B','Y','VCC','GND'],nor:['A','B','Y','VCC','GND'],xor:['A','B','Y','VCC','GND'],not:['A','Y','VCC','GND'],schmitt:['A','Y','VCC','GND'],
   led:['A','K'],zener:['A','K'],pnp:['C','B','E'],switch:['one','two'],pot:['one','W','two'],isrc:['P','N'],
   njfet:['D','G','S'],pjfet:['D','G','S'],opamp:['INP','INN','OUT'],xfmr:['P1','P2','S1','S2'],
   pbno:['one','two'],pbnc:['one','two'],spdt:['COM','A','B'],dpdt:['COM1','A1','B1','COM2','A2','B2'],
   battery:['P','N'],ecap:['one','two'],lamp:['one','two'],bridge:['AC1','AC2','P','N'],relay:['COIL1','COIL2','COM','NO','NC'],vreg:['IN','GND','OUT'],lm317:['IN','ADJ','OUT'],ne555:['GND','TRIG','OUT','RESET','CTRL','THR','DIS','VCC'],lm358:['INP','INN','VCC','VEE','OUT'],tl072:['INP','INN','VCC','VEE','OUT'],ldr:['one','two'],ntc:['one','two'],buzzer:['P','N']};
  const refs=new Set();
  const components = graph.components.map((p,i) => {
    const item='Component '+(i+1);
    if(!p||typeof p.ref!=='string'||!/^[A-Za-z][A-Za-z0-9_]{0,23}$/.test(p.ref))throw Error(item+' needs a ref such as R1');
    if(refs.has(p.ref.toUpperCase()))throw Error('The component name '+p.ref+' is used more than once');
    refs.add(p.ref.toUpperCase());
    if(typeof p.type!=='string'||!Object.hasOwn(pins,p.type))throw Error(p.ref+' needs a supported type such as resistor, capacitor or vdc');
    if(typeof p.value!=='string'||!p.value.trim()||p.value.length>24)throw Error(p.ref+' needs a value with units as text, such as "1 kΩ"');
    const need=pins[p.type];
    if(!p.pins||typeof p.pins!=='object'||Array.isArray(p.pins)||Object.keys(p.pins).length!==need.length||
       need.some(pin=>!Object.hasOwn(p.pins,pin)||typeof p.pins[pin]!=='string'||!nodeToken.test(p.pins[pin])))
      throw Error(p.ref+' needs a pins object with '+need.join(', ')+' mapped to node names. Use "0" for ground');
    const out={ref:p?.ref,type:p?.type,value:p?.value,pins:p?.pins};
    if(p&&Object.hasOwn(p,'modelPart')){
      if(!({'1N4148':'diode','1N5819':'schottky','BAT54':'schottky','2N3904':'npn','BC547B':'npn','2N3906':'pnp','BC557B':'pnp','2N5457':'njfet','J113':'njfet','1N4733A':'zener','1N4742A':'zener','BZX79C3V3':'zener','BZX79C4V7':'zener','BZX79C5V1':'zener','BZX79C5V6':'zener','BZX79C6V2':'zener','BZX79C9V1':'zener','BZX79C12':'zener','BZX79C15':'zener'}[p.modelPart]===p.type))throw Error('Unsupported part-specific simulation model');
      out.modelPart=p.modelPart;
    }
    if(p&&Object.hasOwn(p,'pulseHighUs')){
      if(p.type!=='pulse'||!Number.isInteger(p.pulseHighUs)||p.pulseHighUs<100||p.pulseHighUs>50000)throw Error('Invalid custom pulse high time');
      out.pulseHighUs=p.pulseHighUs;
    }
    if(p&&Object.hasOwn(p,'pulsePeriodUs')){
      if(Object.hasOwn(p,'pulsePeriodUs')&&(p.type!=='pulse'||p.heldStep===true||!Number.isInteger(p.pulsePeriodUs)||p.pulsePeriodUs<101||p.pulsePeriodUs>100000||(p.pulseHighUs??Math.floor(p.pulsePeriodUs/2))>= p.pulsePeriodUs))throw Error('Invalid pulse period');
      out.pulsePeriodUs=p.pulsePeriodUs;
    }
    for(const k of ['pulseRiseUs','pulseFallUs']){
      if(!p||!Object.hasOwn(p,k))continue;
      if(p.type!=='pulse'||(p.heldStep&&k==='pulseFallUs')||!Number.isInteger(p[k])||p[k]<1||p[k]>100000)throw Error('Invalid pulse edge time');
      out[k]=p[k];
    }
    if(out.pulsePeriodUs!==undefined&&(out.pulseRiseUs!==undefined||out.pulseFallUs!==undefined)&&(out.pulseHighUs??Math.floor(out.pulsePeriodUs/2))+(out.pulseRiseUs??.1)+(out.pulseFallUs??.1)>=out.pulsePeriodUs)throw Error('Pulse high time plus both edges must fit the period');
    if(p&&Object.hasOwn(p,'pulseDelayUs')){
      if(p.type!=='pulse'||!Number.isInteger(p.pulseDelayUs)||p.pulseDelayUs<0||p.pulseDelayUs>100000||(!p.heldStep&&!Object.hasOwn(p,'pulseHighUs')&&!Object.hasOwn(p,'pulsePeriodUs')))throw Error('Invalid pulse start delay');
      out.pulseDelayUs=p.pulseDelayUs;
    }
    if(p&&Object.hasOwn(p,'heldStep')){
      if(p.type!=='pulse'||p.heldStep!==true||Object.hasOwn(out,'pulseHighUs'))throw Error('Invalid held-step settings');
      out.heldStep=true;
    }
    if(p&&Object.hasOwn(p,'sineHz')){
      if(p.type!=='vac'||!Number.isInteger(p.sineHz)||p.sineHz<10||p.sineHz>10000)throw Error('Invalid sine frequency');
      out.sineHz=p.sineHz;
    }
    return out;
  });
  const out=finish(graph.title ?? 'Circuit graph', components);
  if(Object.hasOwn(graph,'transientStopUs')){
    if(!Number.isInteger(graph.transientStopUs)||graph.transientStopUs<20||graph.transientStopUs>5000000)throw Error('Invalid transient duration');
    out.transientStopUs=graph.transientStopUs;
  }
  return out;
}
globalThis.ohmspireCircuitInput = Object.freeze({looksLikeNetlist, parseNetlist, parseGraph});
}
