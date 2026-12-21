// Deliberately limited to one-unit rectangular symbols with visible pins.
// Unsupported art fails closed. Never copy SVG, links or metadata into the output.
export function readLegacyRectangle(source, name, verifiedPins, canonicalPins = verifiedPins) {
  function check(ok, why) { if (!ok) throw new Error(why); }
  check(typeof source === 'string' && source.length <= 16000, 'Invalid symbol size');
  check(/^[A-Za-z0-9_-]+$/.test(name), 'Invalid symbol name');
  const lines = source.split(/\r?\n/).map(line => line.trim());
  check(lines[0] === 'EESchema-LIBRARY Version 2.4', 'Unsupported library format');
  const definition = lines.filter(line => line.startsWith('DEF '));
  check(definition.length === 1 && definition[0].split(/\s+/)[1] === name &&
    definition[0].split(/\s+/)[7] === '1', 'Expected a single unit matching the requested symbol');
  const begin = lines.indexOf('DRAW'), end = lines.indexOf('ENDDRAW');
  check(begin >= 0 && end > begin && lines[end + 1] === 'ENDDEF' &&
    lines.lastIndexOf('DRAW') === begin && lines.lastIndexOf('ENDDRAW') === end, 'Invalid drawing block');
  const shapes = lines.slice(begin + 1, end).map(line => line.split(/\s+/));
  const rectangles = shapes.filter(row => row[0] === 'S');
  const pins = shapes.filter(row => row[0] === 'X');
  check(rectangles.length === 1 && pins.length > 0 && pins.length <= 32 &&
    pins.length + 1 === shapes.length, 'Unsupported artwork or pin count');
  const number = text => {
    check(/^-?\d{1,4}$/.test(text), 'Invalid symbol coordinate');
    const n = Number(text);
    check(n % 50 === 0 && Math.abs(n) <= 1500, 'Off-grid or out-of-range symbol coordinate');
    return n || 0;
  };
  const rect = rectangles[0];
  check(rect.length === 9 && ['0','1'].includes(rect[5]) && rect[6] === '1', 'Unsupported rectangle variant');
  const [x1,y1,x2,y2] = rect.slice(1,5).map(number);
  const body = [Math.min(x1,x2),-Math.max(y1,y2),Math.max(x1,x2),-Math.min(y1,y2)];
  const [l,t,r,b] = body;
  check(l < r && t < b, 'Empty body');
  const anchors = new Set(), seen = new Set(), output = {};
  const toward = { R:[1,0], L:[-1,0], D:[0,1], U:[0,-1] };
  const art = ['<rect x="'+l+'" y="'+t+'" width="'+(r-l)+'" height="'+(b-t)+'" fill="none" stroke-width="10"/>'];
  for (const row of pins) {
    const [,label,id,x,y,length,dir,,,unit,variant] = row;
    check(row.length === 12 && unit === '1' && variant === '1' && Object.hasOwn(toward,dir), 'Unsupported pin variant');
    check(Object.hasOwn(verifiedPins,id) && verifiedPins[id] === label && !seen.has(id), 'Pin differs from verified mapping');
    check(/^~?[A-Za-z][A-Za-z0-9_]{0,7}$/.test(label) && /^[1-9]\d{0,2}$/.test(id), 'Invalid pin label or number');
    const canonical = canonicalPins[id];
    check(typeof canonical === 'string' && /^~?[A-Za-z][A-Za-z0-9_]{0,7}$/.test(canonical), 'Invalid canonical pin role');
    const role = canonical.replace(/^~/,'');
    check(!Object.hasOwn(output,role), 'Duplicate pin role');
    const at = [number(x),-number(y)||0], size = number(length), [dx,dy] = toward[dir];
    const lead = [at[0]+size*dx,at[1]+size*dy], normal = [(-50*dx)||0,(-50*dy)||0];
    check(size >= 50 && !anchors.has(at.join(',')), 'Invalid or repeated pin anchor');
    const [u,v] = lead;
    check(dx ? u === (dx > 0 ? l : r) && v > t && v < b : v === (dy > 0 ? t : b) && u > l && u < r, 'Pin does not meet the correct body edge');
    seen.add(id); anchors.add(at.join(','));
    output[role] = {at,normal,lead,num:id};
    art.push('<line x1="'+at[0]+'" y1="'+at[1]+'" x2="'+u+'" y2="'+v+'" data-pin="'+id+'"/>');
    const tx=u+(dx||0)*22,ty=v+(dy||0)*26;
    const align=dx>0?'start':dx<0?'end':'middle';
    art.push('<text x="'+tx+'" y="'+ty+'" font-size="32" text-anchor="'+align+'" dominant-baseline="central" fill="currentColor" stroke="none">'+(canonical.startsWith('~')?'/':'')+role+' '+id+'</text>');
  }
  check(seen.size === Object.keys(verifiedPins).length, 'Missing verified pin');
  return {body,art:art.join(''),pins:output,omittedNC:[]};
}
