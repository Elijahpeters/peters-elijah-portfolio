'use strict';
{
const W=[[0.0,0.0],[0.0233,0.0],[0.0473,0.0],[0.0713,0.0],[0.0817,0.0002],[0.0851,0.0002],[0.0885,0.0002],[0.0918,0.0004],[0.0952,0.0004],[0.0986,0.0004],[0.1022,0.0007],[0.1056,0.0007],[0.1089,0.0007],[0.1128,0.001],[0.1162,0.001],[0.1195,0.0009],[0.1234,0.0013],[0.1268,0.0013],[0.13,0.0013],[0.1344,0.0018],[0.1378,0.0017],[0.1401,0.0022],[0.1455,0.0023],[0.1489,0.0022],[0.1534,0.0029],[0.1567,0.0028],[0.16,0.0027],[0.165,0.0036],[0.1683,0.0035],[0.1714,0.0047],[0.1768,0.0045],[0.18,0.0043],[0.1856,0.0056],[0.1889,0.0054],[0.1949,0.0069],[0.1982,0.0068],[0.2022,0.0086],[0.2079,0.0083],[0.2103,0.0094],[0.2179,0.0101],[0.2216,0.0122],[0.2286,0.0122],[0.2331,0.015],[0.2392,0.0145],[0.2468,0.0176],[0.25,0.0171],[0.2584,0.0205],[0.262,0.0237],[0.27,0.0237],[0.2794,0.0278],[0.2888,0.0325],[0.2942,0.0377],[0.3012,0.0406],[0.3116,0.0468],[0.3254,0.056],[0.3391,0.0637],[0.35,0.0735],[0.3606,0.0904],[0.3726,0.1118],[0.3873,0.1418],[0.4,0.1715],[0.4107,0.2082],[0.4219,0.2497],[0.4365,0.3081],[0.45,0.3626],[0.4601,0.4109],[0.4714,0.4742],[0.4862,0.5541],[0.5,0.6233],[0.5106,0.6856],[0.5224,0.758],[0.5373,0.8427],[0.55,0.9085],[0.5614,0.9799],[0.5731,1.0483],[0.5881,1.1283],[0.6,1.1875],[0.6116,1.2583],[0.6242,1.3294],[0.6391,1.4014],[0.65,1.4559],[0.6619,1.5279],[0.6748,1.6013],[0.6898,1.6709],[0.7,1.7258],[0.7121,1.8023],[0.7259,1.8832],[0.74,1.9503],[0.7505,2.0116],[0.7624,2.0907],[0.777,2.1777],[0.79,2.2429],[0.8011,2.3114],[0.8128,2.3905],[0.8275,2.4786],[0.84,2.5421],[0.8514,2.612],[0.863,2.6909],[0.8777,2.7769],[0.89,2.8376],[0.9013,2.9048],[0.9132,2.9834],[0.9284,3.0665],[0.94,3.1224],[0.9532,3.208],[0.9664,3.2829],[0.98,3.3407],[0.9929,3.4183],[1.0048,3.4873],[1.0199,3.5504],[1.03,3.6013],[1.0436,3.6829],[1.0565,3.7495],[1.07,3.7997],[1.0812,3.8528],[1.0938,3.9267],[1.1079,3.9909],[1.12,4.0336],[1.1324,4.0914],[1.144,4.1535],[1.1581,4.2113],[1.17,4.249],[1.1823,4.3003],[1.1942,4.3592],[1.2082,4.4101],[1.22,4.442],[1.2322,4.486],[1.2443,4.5406],[1.258,4.584],[1.27,4.6093],[1.2829,4.652],[1.2945,4.696],[1.3094,4.7268],[1.32,4.7494],[1.3345,4.7988],[1.3462,4.8282],[1.36,4.8413],[1.3713,4.8626],[1.3845,4.9026],[1.398,4.9239],[1.41,4.93],[1.4146,4.9508],[1.4232,4.9531],[1.4347,4.9776],[1.4497,4.982],[1.46,4.989],[1.4746,5.0146],[1.4861,5.0244],[1.5,5.0143],[1.5111,5.0163],[1.5246,5.0342],[1.5361,5.0368],[1.5377,5.0339],[1.55,5.0187],[1.5629,5.0185],[1.5747,5.0267],[1.5894,5.0117],[1.6,5.0029],[1.6139,5.0059],[1.6249,5.0087],[1.6397,4.9914],[1.65,4.9861],[1.6641,4.9935],[1.6755,4.9979],[1.69,4.9806],[1.7005,4.9794],[1.7146,4.9953],[1.727,4.998],[1.74,4.984],[1.7522,4.986],[1.7646,5.0021],[1.7789,4.9982],[1.79,4.9919],[1.8042,5.005],[1.8157,5.0116],[1.83,4.9964],[1.841,4.9955],[1.8546,5.0116],[1.8677,5.0113],[1.88,4.9972],[1.8927,4.9986],[1.9047,5.0104],[1.9192,5.0013],[1.93,4.9943],[1.9442,5.0044],[1.9556,5.009],[1.97,4.9918],[1.9806,4.99],[1.9946,5.0049],[2.0071,5.0059],[2.02,4.9902],[2.0321,4.9901],[2.0446,5.0046],[2.0586,5.0004],[2.07,4.9908],[2.0836,4.9979],[2.095,5.0069],[2.11,4.9921],[2.1201,4.9921],[2.1346,5.0068],[2.1465,5.0093],[2.16,4.9931],[2.1715,4.992],[2.1846,5.0075],[2.198,5.006],[2.21,4.9933],[2.223,4.9964],[2.2347,5.0076],[2.2495,4.997],[2.26,4.9927],[2.2745,5.0059],[2.2859,5.009],[2.3,4.9923],[2.3109,4.9907],[2.3246,5.0063],[2.3374,5.0068],[2.35,4.992],[2.3624,4.9928],[2.3746,5.0063],[2.3889,5.0002],[2.4,4.9921],[2.4139,5.0009],[2.4253,5.0082],[2.44,4.9923],[2.4503,4.9917],[2.4646,5.0066],[2.4768,5.0086],[2.49,4.9925],[2.5018,4.9917],[2.5146,5.0068],[2.5283,5.0039],[2.54,4.9926],[2.5533,4.9974],[2.5648,5.0073],[2.5798,4.9943],[2.59,4.9924],[2.6046,5.0066],[2.6162,5.009],[2.63,4.9924],[2.6412,4.9909],[2.6546,5.0065],[2.6677,5.0062],[2.68,4.9923],[2.6927,4.9942],[2.7047,5.0067],[2.7192,4.9985],[2.73,4.9923],[2.7442,5.0033],[2.7556,5.0088],[2.77,4.9924],[2.7806,4.9912],[2.7946,5.0066],[2.8071,5.0079],[2.82,4.9924],[2.8321,4.9923],[2.8446,5.0067],[2.8586,5.0022],[2.87,4.9924],[2.8836,4.9991],[2.895,5.0077],[2.91,4.9925],[2.9201,4.9923],[2.9346,5.0066],[2.9465,5.0088],[2.96,4.9924],[2.9715,4.9911],[2.9846,5.0066],[2.998,5.0051],[3.01,4.9924],[3.023,4.9956],[3.0347,5.0069],[3.0495,4.9964],[3.06,4.9923],[3.0745,5.0057],[3.0859,5.009],[3.1,4.9924],[3.1109,4.9909],[3.1246,5.0066],[3.1374,5.0072],[3.15,4.9924],[3.1624,4.9932],[3.1746,5.0067],[3.1889,5.0005],[3.2,4.9924],[3.2139,5.0011],[3.2253,5.0083],[3.24,4.9924],[3.2503,4.9917],[3.2646,5.0066],[3.2768,5.0085],[3.29,4.9924],[3.3018,4.9916],[3.3146,5.0066],[3.3283,5.0037],[3.34,4.9924],[3.3533,4.9973],[3.3648,5.0072],[3.3798,4.9942],[3.39,4.9923],[3.4046,5.0065],[3.4162,5.009],[3.43,4.9924],[3.4412,4.9909],[3.4546,5.0066],[3.4677,5.0062],[3.48,4.9924],[3.4927,4.9943],[3.5047,5.0068],[3.5192,4.9986],[3.53,4.9924],[3.5442,5.0034],[3.5556,5.0088],[3.57,4.9924],[3.5806,4.9912],[3.5946,5.0066],[3.6071,5.0079],[3.62,4.9924],[3.6321,4.9923],[3.6446,5.0066],[3.6586,5.0022],[3.67,4.9924],[3.6836,4.9991],[3.695,5.0077],[3.71,4.9925],[3.7201,4.9923],[3.7346,5.0066],[3.7465,5.0088],[3.76,4.9924],[3.7715,4.9911],[3.7846,5.0066],[3.798,5.0051],[3.81,4.9924],[3.823,4.9957],[3.8347,5.0069],[3.8495,4.9965],[3.86,4.9924],[3.8745,5.0057],[3.8859,5.009],[3.9,4.9924],[3.9109,4.9909],[3.9246,5.0066],[3.9374,5.0072],[3.95,4.9924],[3.9624,4.9932],[3.9746,5.0067],[3.9889,5.0005],[4.0,4.9924],[4.0139,5.0011],[4.0253,5.0083],[4.04,4.9924],[4.0503,4.9917],[4.0646,5.0066],[4.0768,5.0085],[4.09,4.9924],[4.1018,4.9916],[4.1146,5.0066],[4.1283,5.0037],[4.14,4.9924],[4.1533,4.9973],[4.1648,5.0072],[4.1798,4.9942],[4.19,4.9923],[4.2046,5.0065],[4.2162,5.009],[4.23,4.9924],[4.2412,4.9909],[4.2546,5.0066],[4.2677,5.0062],[4.28,4.9924],[4.2927,4.9943],[4.3047,5.0068],[4.3192,4.9986],[4.33,4.9924],[4.3442,5.0034],[4.3556,5.0088],[4.37,4.9924],[4.3806,4.9912],[4.3946,5.0066],[4.4071,5.0079],[4.42,4.9924],[4.4321,4.9923],[4.4446,5.0066],[4.4586,5.0022],[4.47,4.9924],[4.4836,4.9991],[4.495,5.0077],[4.51,4.9925],[4.5201,4.9923],[4.5346,5.0066],[4.5465,5.0088],[4.56,4.9924],[4.5715,4.9911],[4.5846,5.0066],[4.598,5.0051],[4.61,4.9924],[4.623,4.9957],[4.6347,5.0069],[4.6495,4.9965],[4.66,4.9924],[4.6745,5.0057],[4.6859,5.009],[4.7,4.9924],[4.7109,4.9909],[4.7246,5.0066],[4.7374,5.0072],[4.75,4.9924],[4.7624,4.9932],[4.7746,5.0067],[4.7889,5.0005],[4.8,4.9924],[4.8139,5.0011],[4.8253,5.0083],[4.84,4.9924],[4.8503,4.9917],[4.8646,5.0066],[4.8768,5.0085],[4.89,4.9924],[4.9018,4.9916],[4.9146,5.0066],[4.9283,5.0037],[4.94,4.9924],[4.9533,4.9973],[4.9648,5.0072],[4.9798,4.9942],[4.99,4.9923],[5.0046,5.0065],[5.0162,5.009],[5.03,4.9924],[5.0412,4.9909],[5.0546,5.0066],[5.0677,5.0062],[5.08,4.9924],[5.0927,4.9943],[5.1047,5.0068],[5.1192,4.9986],[5.13,4.9924],[5.1442,5.0034],[5.1556,5.0088],[5.17,4.9924],[5.1806,4.9912],[5.1946,5.0066],[5.2071,5.0079],[5.22,4.9924],[5.2321,4.9923],[5.2446,5.0066],[5.2586,5.0022],[5.27,4.9924],[5.2836,4.9991],[5.295,5.0077],[5.31,4.9925],[5.3201,4.9923],[5.3346,5.0066],[5.3465,5.0088],[5.36,4.9924],[5.3715,4.9911],[5.3846,5.0066],[5.398,5.0051],[5.41,4.9924],[5.423,4.9957],[5.4347,5.0069],[5.4495,4.9965],[5.46,4.9924],[5.4745,5.0057],[5.4859,5.009],[5.5,4.9924],[5.5109,4.9909],[5.5246,5.0066],[5.5374,5.0072],[5.55,4.9924],[5.5624,4.9932],[5.5746,5.0067],[5.5889,5.0005],[5.6,4.9924],[5.6139,5.0011],[5.6253,5.0083],[5.64,4.9924],[5.6503,4.9917],[5.6646,5.0066],[5.6768,5.0085],[5.69,4.9924],[5.7018,4.9916],[5.7146,5.0066],[5.7283,5.0037],[5.74,4.9924],[5.7533,4.9973],[5.7648,5.0072],[5.7798,4.9942],[5.79,4.9923],[5.8046,5.0065],[5.8162,5.009],[5.83,4.9924],[5.8412,4.9909],[5.8546,5.0066],[5.8677,5.0062],[5.88,4.9924],[5.8927,4.9943],[5.9047,5.0068],[5.9192,4.9986],[5.93,4.9924],[5.9442,5.0034],[5.9556,5.0088],[5.97,4.9924],[5.9806,4.9912],[5.9946,5.0066],[6.0,4.9925]];

const rvs=document.querySelectorAll('.rv');
if('IntersectionObserver' in window){document.documentElement.classList.add('js');const io=new IntersectionObserver(es=>{for(const e of es)if(e.isIntersecting){e.target.classList.add('in');io.unobserve(e.target)}},{rootMargin:'0px 0px -8% 0px'});rvs.forEach(r=>io.observe(r))}
const svg=document.getElementById('chart');
let drawn=false;
function draw(){
 const w=svg.clientWidth,h=svg.clientHeight;if(!w||!h)return;
 const L=34,R=12,T=14,B=28,x=t=>L+t/6*(w-L-R),y=v=>T+(1-v/6)*(h-T-B);
 let g='';
 for(const v of [0,2,4,6])g+=`<line class="grid" x1="${L}" x2="${w-R}" y1="${y(v)}" y2="${y(v)}"/><text x="${L-10}" y="${y(v)+4}" text-anchor="end">${v}</text>`;
 for(const t of [0,1,2,3,4,5,6])g+=`<text x="${x(t)}" y="${h-8}" text-anchor="middle">${t}</text>`;
  const pts=W.map(([t,v])=>`${x(t).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
 const area=`${x(0)},${y(0)} ${pts} ${x(6)},${y(0)}`;
 let pk=W.reduce((a,b)=>b[1]>a[1]?b:a);
 const px=x(pk[0]),py=y(pk[1]),lx=Math.min(px+14,w-R-150);
 g+=`<defs><linearGradient id="fg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--hot)" stop-opacity=".18"/><stop offset="1" stop-color="var(--hot)" stop-opacity="0"/></linearGradient></defs>`;
 g+=`<polygon points="${area}" fill="url(#fg)"/>`;
 g+=`<line class="tgt" x1="${L}" x2="${w-R}" y1="${y(5)}" y2="${y(5)}"/>`;
 g+=`<polyline class="curve${drawn?'':' draw'}" points="${pts}"/>`;
 g+=`<circle cx="${px}" cy="${py}" r="4" fill="var(--surface)" stroke="var(--hot)" stroke-width="2"/>`;
 g+=w<420?`<text class="ann" x="${w-R}" y="${y(5)+38}" text-anchor="end">Peak 0.74% over target</text>`:`<text class="ann" x="${lx}" y="${py-14}">Peak 0.74% over target</text>`;
 g+=`<text x="${w-R}" y="${y(5)+18}" text-anchor="end">5 V target</text>`;
 g+=`<text x="${L+6}" y="${T+10}">VOUT (V)</text><text x="${w-R}" y="${y(0)-8}" text-anchor="end">Time (ms)</text>`;
 svg.setAttribute('viewBox',`0 0 ${w} ${h}`);
 svg.innerHTML=g;
 const c=svg.querySelector('.curve');
 if(!drawn){const len=c.getTotalLength();c.style.strokeDasharray=len;c.style.setProperty('--len',len);c.addEventListener('animationend',()=>{c.style.strokeDasharray='none'},{once:true});drawn=true}
}
const ro=new ResizeObserver(draw);ro.observe(svg);

const root=document.documentElement,dlg=document.getElementById('settings'),cur=document.getElementById('cur');
const label={system:'Following your device',light:'Light theme on',dark:'Dark theme on'};
const storeKey='ohmspire-theme';
// Dark is the default look; Light and Follow device stay in Settings for anyone who picks them.
function getMode(){let m='dark';try{m=localStorage.getItem(storeKey)||'dark'}catch{}return label[m]?m:'dark'}
function setMode(m,save){root.dataset.theme=m;if(save){try{localStorage.setItem(storeKey,m)}catch{}}document.getElementById('m-'+m).checked=true;cur.textContent=label[m]}
setMode(getMode(),false);
addEventListener('pageshow',()=>setMode(getMode(),false));addEventListener('storage',e=>{if(e.key===storeKey||e.key===null)setMode(getMode(),false)});
for(const r of document.querySelectorAll('input[name=theme]'))r.addEventListener('change',()=>setMode(r.value,true));
function openS(){if(dlg.showModal)dlg.showModal();else dlg.setAttribute('open','');document.querySelector('input[name=theme]:checked').focus()}
document.getElementById('openS').addEventListener('click',openS);document.getElementById('openS2').addEventListener('click',openS);
document.getElementById('closeS').addEventListener('click',()=>dlg.close());
dlg.addEventListener('click',e=>{if(e.target===dlg)dlg.close()});
for(const c of document.querySelectorAll('.card'))c.addEventListener('pointermove',e=>{const r=c.getBoundingClientRect();c.style.setProperty('--mx',(e.clientX-r.left)+'px');c.style.setProperty('--my',(e.clientY-r.top)+'px')});
const still=matchMedia('(prefers-reduced-motion: reduce)').matches;
if(!still)for(const el of document.querySelectorAll('.cu')){const v=el.dataset.v,d=(v.split('.')[1]||'').length,n=parseFloat(v),t0=performance.now()+500;const step=t=>{const k=Math.min(1,Math.max(0,(t-t0)/1100)),e=1-(1-k)**3;el.textContent=(n*e).toFixed(d);if(k<1)requestAnimationFrame(step);else el.textContent=v};el.textContent=(0).toFixed(d);requestAnimationFrame(step)}
const ind=document.querySelector('.ind');
function slide(b){ind.style.width=b.offsetWidth+'px';ind.style.transform=`translateX(${b.offsetLeft-4}px)`}
const tw=document.getElementById('tw'),tc=document.getElementById('tc'),pw=document.getElementById('pw'),pc=document.getElementById('pc');
function show(wave){slide(wave?tw:tc);tw.setAttribute('aria-pressed',wave);tc.setAttribute('aria-pressed',!wave);pw.hidden=!wave;pc.hidden=wave;if(wave)draw()}
slide(tw);const ro2=new ResizeObserver(()=>slide(tw.getAttribute('aria-pressed')==='true'?tw:tc));ro2.observe(tw.parentElement);
tw.addEventListener('click',()=>show(true));tc.addEventListener('click',()=>show(false));
for(const b of [tw,tc])b.addEventListener('keydown',e=>{if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();const n=b===tw?tc:tw;n.focus();n.click()}});
}

{
const bot=document.getElementById('bot'),box=document.getElementById('ask'),go=document.getElementById('ask-go'),out=document.getElementById('ask-out');
if(bot&&box&&go&&out){
 const still=matchMedia('(prefers-reduced-motion: reduce)');
 const status=document.getElementById('ask-status'), assistant=globalThis.ohmspireAssistant;
 const latest=document.getElementById('home-chat-latest');
 const followChat=latest&&globalThis.followOhmspireChat?.(out,latest);
 let held=0,idle=null,step=0,busy=false;
 const conversation=[];
 const mood=(m,ms)=>{bot.dataset.mood=m;clearTimeout(held);if(ms)held=setTimeout(()=>{bot.dataset.mood='smile';cycle()},ms)};
 function cycle(){clearTimeout(idle);if(still.matches)return;idle=setTimeout(()=>{if(document.activeElement===box||bot.dataset.mood==='think'){cycle();return}const seq=['happy','smile','curious','smile'];mood(seq[step++%seq.length]);cycle()},3800)}
 cycle();
 // the eyes follow the pointer a little on devices that have one
 const look=e=>{if(still.matches)return;const r=bot.getBoundingClientRect(),dx=e.clientX-(r.left+r.width/2),dy=e.clientY-(r.top+r.height/2),d=Math.hypot(dx,dy)||1,k=Math.min(1,d/400);bot.style.setProperty('--lx',(dx/d*7*k).toFixed(1)+'px');bot.style.setProperty('--ly',(dy/d*5*k).toFixed(1)+'px')};
 if(matchMedia('(pointer:fine)').matches)addEventListener('pointermove',look,{passive:true});
 bot.addEventListener('click',()=>mood('happy',1400));
 const fit=()=>{box.style.height='auto';box.style.height=Math.min(box.scrollHeight,160)+'px'};
 const sync=()=>{go.disabled=busy||!box.value.trim()};
 box.addEventListener('focus',()=>{mood('curious');bot.style.setProperty('--ly','5px')});
 box.addEventListener('blur',()=>{if(bot.dataset.mood==='curious')mood('smile');bot.style.setProperty('--ly','0px')});
 box.addEventListener('input',()=>{fit();sync()});
 // Circuit Studio's address, taken from the page's own nav so it works wherever the page is served.
 const studioUrl=()=>document.querySelector('a[href*="circuit-studio"],a[aria-label="Circuit Studio"]')?.href||'/ohmspire/circuit-studio/';
 const mentionsStudio=t=>/\bstudio\b/i.test(String(t).replace(/pcb studio/gi,''));
 function studioLink(){const a=document.createElement('a');a.className='ask-open';a.href=studioUrl();a.textContent='Open Circuit Studio';return a;}
 function addTurn(role,text){
  // Chat bubbles, as in Circuit Studio: the speaker's name stays for screen readers only.
  const p=document.createElement('p');p.dataset.who=role==='user'?'you':'ohmspire';
  const label=document.createElement('span');label.className='sr';
  label.textContent=role==='user'?'You: ':'Ohmspire: ';
  p.append(label,text);
  // Any reply about Circuit Studio carries a link that opens it.
  if(role!=='user'&&mentionsStudio(text))p.append(' ',studioLink());
  out.append(p);
  while(out.childElementCount>12)out.firstElementChild.remove();
 }
 // Opening Circuit Studio is the page's job, not the AI's: plain requests to go there open it at once.
 const clean=t=>t.toLowerCase().replace(/[’']/g,'').replace(/[^a-z ]+/g,' ').replace(/\b(please|pls|now|ohmspire)\b/g,' ').replace(/\s+/g,' ').trim();
 const goStudio=/^(?:(?:can you |could you |i want to |i wanna |lets |let me )?(?:open|launch|start|go to|take me to|bring me to|send me to|show me|show|enter|switch to) )?(?:the )?(?:circuit )?studio(?: page)?$/;
 const goThere=/^(?:yes |ok |okay |sure )?(?:(?:can you |could you )?(?:take me|bring me|send me|go|lets go|open it|take me there|go there|open|launch it)(?: there| to it| to the studio)?)$/;
 const circuitWords=/\b(circuit|resistor|capacitor|inductor|diode|led|transistor|mosfet|op ?amp|opamp|555|relay|motor|filter|rectifier|regulator|divider|oscillator|amplifier|buck|boost|battery|volt|ohm|farad|henry)/i;
 const describesCircuit=t=>circuitWords.test(String(t).replace(/(?:circuit|pcb) studio/gi,''));
 function studioRequest(text){
  const t=clean(text);
  if(goStudio.test(t))return true;
  if(!goThere.test(t))return false;
  const recent=conversation.slice(-2).map(m=>m.text);
  return recent.some(mentionsStudio)||conversation.some(m=>m.role==='user'&&describesCircuit(m.text));
 }
 function openStudio(text){
  // Carry the latest circuit the visitor described, so Studio starts on it.
  const described=[...conversation].reverse().find(m=>m.role==='user'&&describesCircuit(m.text)&&!studioRequest(m.text));
  if(described)globalThis.ohmspireStudioHandoff?.save(described.text);
  addTurn('user',text);box.value='';fit();
  addTurn('assistant','Opening Circuit Studio…');
  conversation.push({role:'user',text},{role:'assistant',text:'Opening Circuit Studio…'});
  status.textContent='';mood('happy',1400);busy=true;sync();
  setTimeout(()=>location.assign(studioUrl()),650);
 }
 async function send(){
  const text=box.value.trim();if(!text||busy)return;
  if(studioRequest(text)){openStudio(text);return;}
  const owner=assistant?.ownerReply?.(text);
  if(owner){addTurn('user',text);box.value='';fit();addTurn('assistant',owner);conversation.push({role:'user',text},{role:'assistant',text:owner});status.textContent='';sync();return;}
  followChat?.();
  busy=true;sync();mood('think');
  status.textContent='Reading your message…';
  const request=[...conversation.slice(-8),{role:'user',text}];
  let leaving=false;
  try{
   if(!await assistant?.whenReady())throw Error('Ohmspire chat isn’t available here right now. You can still open Circuit Studio directly.');
   const answer=await assistant.ask(request,null,null,{home:true,onProgress:stage=>{
    if(stage==='waiting')status.textContent='Still working on it…';
    else if(stage==='designing')status.textContent='Thinking…';
   }});
   addTurn('user',text);box.value='';fit();
   const message=answer.kind==='circuit'?'Taking you to Circuit Studio…':answer.message;
   addTurn('assistant',message);
   conversation.splice(0,conversation.length,...request,{role:'assistant',text:message});
   status.textContent='';
   mood('happy',1400);
   if(answer.kind==='circuit'){
    if(!globalThis.ohmspireStudioHandoff?.save(answer.brief)){
     status.textContent='This browser blocked the handoff. Copy your request and open Circuit Studio directly.';
     box.value=text;fit();return;
    }
    leaving=true;
    // Let the handoff message paint before navigating.
    setTimeout(()=>location.assign('/ohmspire/circuit-studio/'),650);
   }
  }catch(err){mood('sorry',1500);status.textContent=/^Ohmspire/.test(err?.message)?err.message:'Ohmspire couldn’t answer right now. Your message is still here. Try again.';}
  finally{if(!leaving){busy=false;sync();}}
 }
 addEventListener('pageshow',e=>{if(e.persisted){busy=false;sync();}});
 go.addEventListener('click',send);
 box.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();send()}});
 for(const c of document.querySelectorAll('[data-ask]'))c.addEventListener('click',()=>{if(busy)return;box.value=c.dataset.ask;fit();sync();send()});
 sync();
}
}

/* feedback:start */
{
const fdlg=document.getElementById('feedback'),fopen=document.getElementById('openF');
if(fdlg&&fopen){
 // FormSubmit delivers the message by email. Nothing is stored on this site.
 const feedbackUrl='https://formsubmit.co/ajax/42c4ec36902d87fd758ad1b45c01fd35';
 const msg=document.getElementById('fb-msg'),em=document.getElementById('fb-email'),hp=document.getElementById('fb-website'),send=document.getElementById('fb-send'),lbl=document.getElementById('fb-label'),st=document.getElementById('fb-status');
 // FormSubmit sends the email before it answers, which can take a while, so wait up to a minute for its answer
 const waitMs=60000;
 let opened=0,state='idle',count=0;
 const fsync=()=>{send.dataset.state=state;send.disabled=state!=='idle'||msg.value.trim().length<3;};
 const setLabel=t=>{lbl.textContent=t};
 const clearNote=()=>{st.textContent='';delete st.dataset.state;};
 const note=(kind,t)=>{st.dataset.state=kind;st.textContent=t;};
 const failed=t=>{state='idle';setLabel('Try again');note('err',t);fsync();};
 const done=()=>{state='sent';setLabel('Sent');clearNote();msg.value='';em.value='';fsync();};
 const fclose=()=>{if(fdlg.close)fdlg.close();else fdlg.removeAttribute('open')};
 fopen.addEventListener('click',()=>{opened=Date.now();if(state!=='sending'){state='idle';setLabel('Send');clearNote();}fsync();if(fdlg.showModal)fdlg.showModal();else fdlg.setAttribute('open','');msg.focus();});
 document.getElementById('closeF').addEventListener('click',fclose);
 fdlg.addEventListener('click',e=>{if(e.target===fdlg)fclose()});
 msg.addEventListener('input',()=>{if(state==='sent'){state='idle';setLabel('Send');clearNote();}fsync();});
 send.addEventListener('click',async()=>{
  const text=msg.value.trim(),reply=em.value.trim();
  if(state!=='idle'||text.length<3)return;
  if(text.length>2000){note('err','Keep the message under 2,000 characters.');return;}
  if(reply&&!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/.test(reply)){note('err','That email address doesn’t look right.');return;}
  // spam checks: a hidden field people never fill, a box sent too fast to be typed, and a cap per visit
  if(hp.value||Date.now()-opened<1500){done();return;}
  if(count>=3){note('err','Thanks, we’ve got your messages. Please try again later.');return;}
  state='sending';setLabel('Sending…');clearNote();fsync();
  const ctl=typeof AbortController==='function'?new AbortController():null;
  let timer=0;
  const late=new Promise((_,no)=>{timer=setTimeout(()=>{if(ctl)ctl.abort();no(new Error('late'))},waitMs)});
  try{
   const r=await Promise.race([fetch(feedbackUrl,{method:'POST',referrerPolicy:'origin',signal:ctl?ctl.signal:undefined,headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({message:text,email:reply||'not given',page:location.pathname,_subject:'Ohmspire feedback',_template:'box',_captcha:'false',_honey:''})}),late]);
   const raw=await Promise.race([r.text(),late]);
   let d={};try{d=JSON.parse(raw)}catch{}
   if(r.ok&&String(d.success)==='true'){count++;done();}
   else if(/activat/i.test(String(d.message||''))){failed('Feedback is being switched on. Please try again a little later.');}
   else{failed('The message couldn’t be sent just now. Please try again.'+(r.status?' (code '+r.status+')':''));}
  }catch(e){
   if(e&&(e.message==='late'||e.name==='AbortError'))failed('The mail service didn’t answer. Please try again.');
   else failed('The message couldn’t be sent. Check your connection and try again.');
  }finally{clearTimeout(timer);}
 });
 fsync();
}
}
/* feedback:end */
