'use strict';
/* Stundenheft-Teil: Zeiterfassung, Tagesbericht, Chef-Eingang, Anmeldung */
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pad=n=>String(n).padStart(2,'0');
const ymd=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
const parseYmd=s=>{const[a,b,c]=s.split('-').map(Number);return new Date(a,b-1,c)};
const hm=d=>pad(d.getHours())+':'+pad(d.getMinutes());
const toMin=t=>{if(!t)return null;const[a,b]=t.split(':').map(Number);return a*60+b};
const fmtH=min=>(min/60).toFixed(2).replace('.',',');
const fmtHM=min=>Math.floor(min/60)+':'+pad(Math.round(min%60));
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,7);
const taskStr=e=>[...(e.tasks||[]),e.note].filter(Boolean).join(', ');
const WD=['So','Mo','Di','Mi','Do','Fr','Sa'];
const WDL=['Sonntag','Montag','Dienstag','Mittwoch','Donnerstag','Freitag','Samstag'];

/* ---------- Speicher (Supabase + Offline-Warteschlange) ---------- */
const CFG=window.BETRIEBSHEFT_CONFIG||{};
/* Bei jeder Änderung hochzählen, zusammen mit CACHE in sw.js */
const APP_VERSION=12,APP_STAND='30.12.2026';
const DEF_SETTINGS={name:'',boss:'',bf:'09:00',bfMin:15,mi:'12:00',miMin:30,sollMoDo:8.25,sollFr:7,urlaub:30,urlaubRest:0,kontoStart:'',kontoUe:0,presets:['Zuschnitt','CNC-Arbeit','Kanten anfahren','Zusammenbau','Montage beim Kunden','Verladen','Nacharbeit']};
let S={entries:{},days:{},settings:{...DEF_SETTINGS}};
let sb=null,me=null,myRole='mitarbeiter',myAktiv=false,myEmail='',OB={};
const lsKey=()=>'bhstunden.'+me,obKey=()=>'bhstunden.ob.'+me;
const saveLocal=()=>{if(!me)return;try{localStorage.setItem(lsKey(),JSON.stringify(S))}catch(e){}};
const saveOB=()=>{if(!me)return;try{localStorage.setItem(obKey(),JSON.stringify(OB))}catch(e){}};
function loadLocal(){
 S={entries:{},days:{},settings:{...DEF_SETTINGS}};OB={};
 try{const o=JSON.parse(localStorage.getItem(lsKey())||'null');if(o){S.entries=o.entries||{};S.days=o.days||{};Object.assign(S.settings,o.settings||{})}}catch(e){}
 try{OB=JSON.parse(localStorage.getItem(obKey())||'{}')||{}}catch(e){OB={}}
}
let flushT=null,flushing=false;
function persist(docId,obj){
 saveLocal();if(!me)return;
 const data=JSON.parse(JSON.stringify(obj));
 if(docId==='settings')OB[docId]={t:'profiles',row:{settings:data,name:data.name||''}};
 else if(docId.startsWith('e_'))OB[docId]={t:'entries',row:{id:data.id,user_id:me,date:data.date,data}};
 else OB[docId]={t:'days',row:{user_id:me,date:data.date,data}};
 saveOB();clearTimeout(flushT);flushT=setTimeout(flush,500);syncInfo();
}
async function flush(){
 if(!sb||!me||flushing||!navigator.onLine){syncInfo();return}
 flushing=true;
 for(const k of Object.keys(OB)){
  const it=OB[k];let r;
  try{
   r=it.t==='profiles'?await sb.from('profiles').update(it.row).eq('id',me)
    :await sb.from(it.t).upsert(it.row,{onConflict:it.t==='entries'?'id':'user_id,date'});
  }catch(e){break}
  if(!r.error){if(OB[k]===it)delete OB[k]}
  else if(r.error.code==='42501'||/row-level security/i.test(r.error.message||'')){delete OB[k];toast('Nicht gespeichert: Tag ist älter als 7 Tage')}
  else{console.warn(r.error);break}
 }
 saveOB();flushing=false;syncInfo();
}
function syncInfo(){
 const n=Object.keys(OB).length;
 const t=!me?'':!navigator.onLine?`Offline – ${n} Änderung(en) werden gesendet, sobald wieder Netz da ist.`:n?`${n} Änderung(en) werden gesendet…`:'Alles gespeichert.';
 const el=$('syncState');if(el)el.textContent=t;
 $('offline').hidden=navigator.onLine||!me;
}
addEventListener('online',()=>{flush();resendOpen();syncInfo()});addEventListener('offline',syncInfo);
setInterval(()=>{if(Object.keys(OB).length)flush()},20000);
async function fetchAll(make){
 const out=[];for(let from=0;;from+=1000){const{data,error}=await make().range(from,from+999);if(error)throw error;out.push(...data);if(data.length<1000)break}
 return out;
}
async function loadServer(){
 const since=addDays(today(),-400);
 const[pr,en,dy]=await Promise.all([
  sb.from('profiles').select('*').eq('id',me).single(),
  fetchAll(()=>sb.from('entries').select('id,data').gte('date',since)),
  fetchAll(()=>sb.from('days').select('date,data').gte('date',since))]);
 if(pr.error)throw pr.error;
 myRole=pr.data.role;myAktiv=myRole==='chef'||!!pr.data.approved;
 const ss=pr.data.settings||{};
 if((ss.u||0)>(S.settings.u||0)&&!OB.settings)S.settings={...DEF_SETTINGS,...ss};
 if(!S.settings.name&&pr.data.name)S.settings.name=pr.data.name;
 const haveE=new Set(),haveD=new Set();
 for(const r of en){haveE.add(r.id);const l=S.entries[r.id];if(!OB['e_'+r.id]&&(!l||(r.data.u||0)>(l.u||0)))S.entries[r.id]=r.data}
 for(const r of dy){haveD.add(r.date);const l=S.days[r.date];if(!OB['d_'+r.date]&&(!l||(r.data.u||0)>(l.u||0)))S.days[r.date]=r.data}
 for(const e of Object.values(S.entries))if(!haveE.has(e.id)&&!OB['e_'+e.id]&&!isLocked(e.date))persist('e_'+e.id,e);
 for(const d of Object.values(S.days))if(!haveD.has(d.date)&&!OB['d_'+d.date]&&!isLocked(d.date))persist('d_'+d.date,d);
 saveLocal();
}
const putEntry=(e,quiet)=>{e.u=Date.now();S.entries[e.id]=e;persist('e_'+e.id,e);if(!quiet)touched(e.date)};
const putDay=(d,quiet)=>{d.u=Date.now();S.days[d.date]=d;persist('d_'+d.date,d);if(!quiet)touched(d.date)};
const putSettings=()=>{S.settings.u=Date.now();persist('settings',S.settings)};

/* ---------- Zustand ---------- */
let cur=ymd(new Date());
const today=()=>ymd(new Date());
const entriesOf=date=>Object.values(S.entries).filter(e=>e.date===date&&!e.del).sort((a,b)=>(a.start||'99').localeCompare(b.start||'99')||a.created-b.created);
const running=()=>Object.values(S.entries).find(e=>!e.del&&e.start&&!e.end&&e.hours==null);
function dayObj(date){
 let d=S.days[date];
 if(!d){const s=S.settings;d={date,pauses:[{id:'bf',label:'Frühstück',start:s.bf,min:+s.bfMin||15,on:true},{id:'mi',label:'Mittag',start:s.mi,min:+s.miMin||30,on:true}]}}
 return d;
}

/* ---------- Rechnen ---------- */
function entryMin(e,pauses,nowMin){
 if(e.hours!=null&&!(e.start&&e.end))return e.hours*60;
 const a=toMin(e.start);let b=e.end?toMin(e.end):nowMin;
 if(a==null||b==null)return 0;
 if(b<a)b+=1440;
 let m=b-a;
 for(const p of pauses){if(!p.on||!p.start)continue;const ps=toMin(p.start),pe=ps+(+p.min||0);m-=Math.max(0,Math.min(b,pe)-Math.max(a,ps))}
 m=Math.max(0,m);
 return m; // jede Minute zählt
}
function dayCalc(date){
 const d=dayObj(date),es=entriesOf(date);
 const nowMin=date===today()?toMin(hm(new Date())):null;
 const rows=es.map(e=>({e,min:entryMin(e,d.pauses,nowMin)}));
 const booked=rows.reduce((s,r)=>s+r.min,0);
 const pauseMin=!es.length?0:d.pauses.filter(p=>p.on).reduce((s,p)=>s+(+p.min||0),0);
 // Pausen, die in keinem Auftrag liegen, kommen extra (z.B. nur-Stunden-Einträge)
 let inside=0;
 for(const p of d.pauses){if(!p.on||!p.start)continue;const ps=toMin(p.start),pe=ps+(+p.min||0);
  for(const{e}of rows){if(e.hours!=null&&!(e.start&&e.end))continue;const a=toMin(e.start);let b=e.end?toMin(e.end):nowMin;if(a==null||b==null)continue;if(b<a)b+=1440;inside+=Math.max(0,Math.min(b,pe)-Math.max(a,ps))}}
 const outside=Math.max(0,pauseMin-inside);
 const allTimed=rows.length&&rows.every(r=>r.e.start);
 const net=allTimed?booked:Math.max(0,booked-outside);
 const gross=allTimed?booked+inside:booked;
 const mon=rows.filter(r=>r.e.art==='Montage').reduce((s,r)=>s+r.min,0);
 return{d,rows,gross,net,pauseMin,mon,werk:booked-mon};
}

/* ---------- Soll, Urlaub, Sperre ---------- */
const LOCK_DAYS=7;
const addDays=(date,n)=>{const d=parseYmd(date);d.setDate(d.getDate()+n);return ymd(d)};
const isLocked=date=>date<addDays(today(),-LOCK_DAYS);
const num=v=>{const n=parseFloat(String(v??'').replace(',','.'));return isFinite(n)?n:0};
const STATUS={urlaub:'Urlaub',urlaub_halb:'Urlaub ½ Tag',urlaub_std:'Urlaub (Std.)',krank:'Krank',feiertag:'Feiertag',abbau:'Überstundenabbau'};
/* Gesetzliche Feiertage Baden-Württemberg */
const holCache={};
function feiertageBW(y){
 if(holCache[y])return holCache[y];
 const a=y%19,b=Math.floor(y/100),c=y%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3),h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451);
 const om=Math.floor((h+l-7*m+114)/31),od=((h+l-7*m+114)%31)+1,ostern=ymd(new Date(y,om-1,od));
 const o=n=>addDays(ostern,n);
 return holCache[y]={[y+'-01-01']:'Neujahr',[y+'-01-06']:'Heilige Drei Könige',[o(-2)]:'Karfreitag',[o(1)]:'Ostermontag',[y+'-05-01']:'Tag der Arbeit',
  [o(39)]:'Christi Himmelfahrt',[o(50)]:'Pfingstmontag',[o(60)]:'Fronleichnam',[y+'-10-03']:'Tag der Deutschen Einheit',[y+'-11-01']:'Allerheiligen',[y+'-12-25']:'1. Weihnachtstag',[y+'-12-26']:'2. Weihnachtstag'};
}
const feiertag=date=>feiertageBW(+date.slice(0,4))[date]||'';
function sollMin(date){if(feiertag(date))return 0;const w=parseYmd(date).getDay();return Math.round((w>=1&&w<=4?num(S.settings.sollMoDo):w===5?num(S.settings.sollFr):0)*60)}
function creditMin(date){const d=S.days[date];if(!d||!d.status)return 0;const so=sollMin(date);
 return d.status==='urlaub'||d.status==='krank'||d.status==='feiertag'?so:d.status==='urlaub_halb'?so/2:d.status==='urlaub_std'?Math.round(num(d.statusH)*60):0}
function urlaubTage(date){const d=S.days[date];if(!d||feiertag(date)||!sollMin(date))return 0;const so=sollMin(date)||480;
 return d.status==='urlaub'?1:d.status==='urlaub_halb'?.5:d.status==='urlaub_std'?num(d.statusH)*60/so:0}
const istMin=date=>dayCalc(date).net+creditMin(date);
function weekStats(){const days=weekDays();return{days,soll:days.reduce((s,d)=>s+sollMin(d),0),ist:days.reduce((s,d)=>s+istMin(d),0)}}
function urlaubStats(){
 const y=cur.slice(0,4),t=today();let gen=0,gep=0;
 for(const k in S.days){if(!k.startsWith(y))continue;const u=urlaubTage(k);if(!u)continue;if(k<=t)gen+=u;else gep+=u}
 const ans=num(S.settings.urlaub)+num(S.settings.urlaubRest);
 return{y,ans,gen,gep,rest:ans-gen-gep};
}
function kontoStats(){
 let start=S.settings.kontoStart;
 if(!start){const ds=[...Object.values(S.entries).filter(e=>!e.del).map(e=>e.date),...Object.keys(S.days).filter(k=>S.days[k].status)];if(!ds.length)return null;start=ds.sort()[0]}
 const end=addDays(today(),-1);let sal=num(S.settings.kontoUe)*60,n=0;
 for(let d=start;d<=end&&n<800;d=addDays(d,1),n++)sal+=istMin(d)-sollMin(d);
 return{start,sal};
}
const fmtD=x=>(Math.round(x*100)/100).toLocaleString('de-DE',{maximumFractionDigits:2});
const fmtS=min=>(min<0?'−':'+')+fmtH(Math.abs(min));


/* ---------- Rendern ---------- */
function render(){
 $('day').value=cur;
 const dt=parseYmd(cur);
 $('daylabel').textContent=WDL[dt.getDay()]+', '+dt.toLocaleDateString('de-DE',{day:'numeric',month:'long',year:'numeric'})+(cur===today()?' · heute':'')+(feiertag(cur)?' · Feiertag: '+feiertag(cur):'');
 $('who').textContent=(S.settings.name||'Name unter Optionen eintragen')+(myRole==='chef'?' · Chef':'');
 const c=dayCalc(cur);
 const lk=isLocked(cur);
 $('lock').innerHTML=lk?`<div class="lockbar">Dieser Tag ist gesperrt<small>Ändern geht nur ${LOCK_DAYS} Tage rückwirkend. Für Korrekturen bitte beim Chef melden.</small></div>`:'';
 $('bHand').disabled=lk;$('bScan').disabled=lk&&cur!==today();
 renderWk();
 const ds=S.days[cur]?.status||'';$('dStatus').value=ds;$('dStatus').disabled=lk;
 $('dStatusH').hidden=ds!=='urlaub_std';$('dStatusH').disabled=lk;if(document.activeElement!==$('dStatusH'))$('dStatusH').value=S.days[cur]?.statusH?String(S.days[cur].statusH).replace('.',','):'';
 $('dStatusNote').textContent=ds?`${STATUS[ds]}: zählt ${fmtH(creditMin(cur))} Std. für den Tag${urlaubTage(cur)?' · '+fmtD(urlaubTage(cur))+' Urlaubstag(e)':''}.`:feiertag(cur)?`${feiertag(cur)} – gesetzlicher Feiertag in Baden-Württemberg, kein Soll. Gearbeitete Stunden zählen als Plus.`:`Soll heute: ${fmtH(sollMin(cur))} Std.`;
 $('tGross').textContent=fmtH(c.gross);$('tPause').textContent=c.pauseMin;$('tNet').textContent=fmtH(c.net);
 // laufend
 const r=running();
 if(r){
  const st=toMin(r.start),now=toMin(hm(new Date()));let dur=now-st;if(r.date!==today()||dur<0)dur=0;
  $('running').innerHTML=`<div class="run"><div class="t">Läuft seit ${esc(r.start)} Uhr · ${esc(r.art)}${r.date!==today()?' · vom '+esc(r.date):''}</div>
  <div class="n">${esc(r.kunde||'Ohne Namen')}</div><div class="t">Auftr.-Nr. ${esc(r.kdnr||'–')} · Pos. ${esc(r.pos||'–')}</div>
  ${taskStr(r)?`<div class="t">${esc(taskStr(r))}</div>`:''}
  <div class="clock">${fmtHM(dur)} h</div><div class="t">zählt minutengenau, Pausen werden abgezogen</div>${uhrMin()>=UHR_MAX?'<div class="t"><b>Läuft ungewöhnlich lange – vergessen zu stoppen?</b> Dann „Bearbeiten“ → „Eigene Zeit“.</div>':''}
  <div class="row"><button id="rStop">Jetzt beenden</button><button class="ghost" id="rEdit">Bearbeiten</button></div></div>`;
  $('rStop').onclick=()=>{r.end=r.date===today()?hm(new Date()):'17:00';putEntry(r);toast('Auftrag beendet um '+r.end);render()};
  $('rEdit').onclick=()=>openSheet(r);
 }else $('running').innerHTML='';
 // Liste
 $('list').innerHTML=c.rows.length?c.rows.map(({e,min})=>{
  const live=e.start&&!e.end&&e.hours==null;
  const time=e.start?`${esc(e.start)} – ${live?'läuft':esc(e.end||'')}`:'nur Stunden';
  return `<button class="card" data-id="${esc(e.id)}"><div><div class="k">${esc(e.kunde||'Ohne Namen')}</div>
   <div class="m"><span class="tag ${esc(e.art)}">${esc(e.art)}</span>${live?'<span class="tag live">läuft</span>':''}${!lk&&ohneAuftrag(e)?'<span class="tag fehlt">zählt bei keinem Auftrag</span>':''}Auftr. ${esc(e.kdnr||'–')} · Pos. ${esc(e.pos||'–')}</div>
   ${taskStr(e)?`<div class="tasks">${esc(taskStr(e))}</div>`:''}</div>
   <div><div class="h">${fmtH(min)}</div><div class="tm">${time}</div></div></button>`}).join('')
  :`<div class="empty">Noch nichts gebucht. Scanne die erste Auftragskarte oder trage von Hand ein.</div>`;
 // Pausen
 const d=c.d;
 $('pauses').innerHTML=d.pauses.map(p=>`<div class="prow" data-p="${esc(p.id)}">
  <input type="checkbox" id="pc_${esc(p.id)}" ${p.on?'checked':''} aria-label="${esc(p.label)} gemacht">
  <label for="pc_${esc(p.id)}">${esc(p.label)}</label>
  <input type="time" value="${esc(p.start||'')}" aria-label="${esc(p.label)} ab" id="pt_${esc(p.id)}">
  ${p.id==='bf'||p.id==='mi'?`<input type="number" value="${esc(p.min)}" aria-label="Minuten" id="pm_${esc(p.id)}" inputmode="numeric">`:`<span style="display:flex;gap:4px"><input type="number" value="${esc(p.min)}" aria-label="Minuten" id="pm_${esc(p.id)}" inputmode="numeric"><button class="x" aria-label="Pause löschen">×</button></span>`}
  </div>`).join('')+`<button class="linkbtn" id="addPause">+ Eigene Pause</button>`;
 $('pauses').querySelectorAll('input,button').forEach(x=>x.disabled=lk);
 renderReport(c);renderWeek();renderKonto();renderChef();
 if(route.v==='start')renderStart();
}
function renderWk(){
 const w=weekStats(),u=urlaubStats(),k=kontoStats();
 const diff=w.ist-w.soll,soD=sollMin(cur),isD=istMin(cur);
 const work=w.days.reduce((s,d)=>s+dayCalc(d).net,0),cr=w.ist-work,den=Math.max(w.soll,w.ist)||1;
 $('wk').innerHTML=`<div class="row"><div><div class="sub">Diese Woche</div><div class="big2">${fmtH(w.ist)} <span class="sub">von ${fmtH(w.soll)} Std.</span></div></div>
  <div>${diff<0?`<span class="miss">noch ${fmtH(-diff)} Std.</span>`:`<span class="plus">${diff>0?'+'+fmtH(diff)+' Std. drüber':'Woche voll'}</span>`}</div></div>
  <div class="prog" aria-hidden="true"><i style="width:${work/den*100}%"></i><i class="cr" style="width:${cr/den*100}%"></i></div>
  <div class="mini"><div><b>${fmtH(isD)}</b><span>Tag (Soll ${fmtH(soD)})</span></div>
  <div><b>${fmtD(u.rest)}</b><span>Resturlaub Tage</span></div>
  <div><b>${k?fmtS(k.sal):'–'}</b><span>Überstunden</span></div></div>`;
}
function renderKonto(){
 const w=weekStats(),u=urlaubStats(),k=kontoStats();const diff=w.ist-w.soll;
 const avg=(num(S.settings.sollMoDo)*4+num(S.settings.sollFr))/5||8;
 $('konto').innerHTML=`<div><b>${fmtH(w.ist)}</b><span>Woche gearbeitet (inkl. Urlaub/Krank/Feiertag)</span></div>
  <div class="${diff<0?'acc':''}"><b>${diff<0?fmtH(-diff):'0,00'}</b><span>Std. fehlen noch (Soll ${fmtH(w.soll)})</span></div>
  <div class="acc"><b>${fmtD(u.rest)}</b><span>Resturlaub Tage ${u.y}</span></div>
  <div><b>${fmtH(u.rest*avg*60)}</b><span>Urlaubsstunden übrig (Ø ${fmtD(avg)} Std./Tag)</span></div>
  <div><b>${fmtD(u.gen)}</b><span>Urlaubstage genommen</span></div>
  <div><b>${fmtD(u.gep)}</b><span>Urlaubstage eingetragen (geplant)</span></div>
  <div class="wide"><b>${k?fmtS(k.sal)+' Std.':'–'}</b><span>${k?`Überstundenkonto seit ${parseYmd(k.start).toLocaleDateString('de-DE')} bis gestern${num(S.settings.kontoUe)?' inkl. Übertrag':''}`:'Überstundenkonto: noch keine Einträge'}</span></div>`;
}
function renderReport(c){
 c=c||dayCalc(cur);
 $('repText').textContent=reportText(cur,c);
 const d=S.days[cur];
 $('sendState').textContent=d?.sent?'Gesendet am '+new Date(d.sent).toLocaleString('de-DE',{dateStyle:'short',timeStyle:'short'})+' · Änderungen gehen automatisch an den Chef.':'';
 $('tagBericht').hidden=!c.rows.length&&!d?.status;$('tagSenden').hidden=!!d?.sent||isLocked(cur);$('tagStand').textContent=d?.sent?'✓ Tagesbericht gesendet. Änderungen gehen automatisch an den Chef.':isLocked(cur)?'Für diesen Tag wurde kein Tagesbericht gesendet.':'Die Stunden zählen schon beim Auftrag. Der Bericht geht erst mit dem Knopf an den Chef.';
 const boss=S.settings.boss;
 $('mailLine').innerHTML=boss?`Per Mail: <a href="mailto:${esc(boss)}?subject=${encodeURIComponent('Stunden '+(S.settings.name||'')+' '+cur)}&body=${encodeURIComponent(reportText(cur,c))}">${esc(boss)}</a> (falls der Link nicht aufgeht: Text kopieren und einfügen)`:'Tipp: Trag unter Optionen die Mail vom Chef ein, dann gibt es hier einen Mail-Link.';
}
function reportText(date,c){
 const dt=parseYmd(date);
 const L=[`Stundenbericht ${S.settings.name||''}`.trim(),`${WDL[dt.getDay()]}, ${dt.toLocaleDateString('de-DE')}`,''];
 const st=S.days[date]?.status;
 if(feiertag(date))L.push(`Feiertag: ${feiertag(date)}`,'');
 if(st)L.push(`Abwesenheit: ${STATUS[st]}${st==='urlaub_std'?' '+fmtD(num(S.days[date].statusH))+' Std.':''}`,'');
 if(!c.rows.length&&!st)L.push('Keine Aufträge gebucht.');
 c.rows.forEach(({e,min},i)=>{
  L.push(`${i+1}. ${e.kunde||'Ohne Namen'} | Auftr.-Nr. ${e.kdnr||'–'} | Pos. ${e.pos||'–'}`);
  L.push(`   ${e.art} · ${e.start?e.start+'–'+(e.end||'läuft'):'ohne Uhrzeit'} · ${fmtH(min)} Std.`);
  if(taskStr(e))L.push(`   Tätigkeit: ${taskStr(e)}`);
 });
 L.push('');
 const ps=c.rows.length?c.d.pauses.filter(p=>p.on):[];
 L.push('Pausen: '+(ps.length?ps.map(p=>`${p.label} ${p.min} Min.${p.start?' ab '+p.start:''}`).join(', '):'keine'));
 L.push(`Montage: ${fmtH(c.mon)} Std. · Werkstatt: ${fmtH(c.werk)} Std.`);
 L.push(`Gesamt netto: ${fmtH(c.net)} Std.`+(creditMin(date)?` (+ ${fmtH(creditMin(date))} Std. ${STATUS[st]})`:''));
 return L.join('\n');
}
const CSVHEAD='Datum;Mitarbeiter;Kunde;Auftragsnr;Position;Art;Von;Bis;Stunden;Tätigkeit';
const csvQ=v=>'"'+String(v??'').replace(/"/g,'""')+'"';
const csvLine=(date,name,r)=>[date.split('-').reverse().join('.'),name,r.kunde,r.kdnr,r.pos,r.art,r.von,r.bis,String(r.std).replace('.',','),r.taet].map(csvQ).join(';');
const rowsOf=c=>c.rows.map(({e,min})=>({id:e.id,kunde:e.kunde||'',kdnr:e.kdnr||'',pos:e.pos||'',art:e.art,von:e.start||'',bis:e.end||'',std:+(min/60).toFixed(2),min:Math.round(min),taet:taskStr(e),...(e.aid?{aid:e.aid}:{})}));
function csvText(date,c){
 const L=[CSVHEAD];
 rowsOf(c).forEach(r=>L.push(csvLine(date,S.settings.name,r)));
 return L.join('\n');
}
function weekDays(){
 const d=parseYmd(cur),mon=new Date(d);mon.setDate(d.getDate()-((d.getDay()+6)%7));
 return Array.from({length:6},(_,i)=>{const x=new Date(mon);x.setDate(mon.getDate()+i);return ymd(x)});
}
function renderWeek(){
 const days=weekDays().map(date=>({date,c:dayCalc(date),cr:creditMin(date),so:sollMin(date)}));
 const max=Math.max(600,...days.map(x=>x.c.net+x.cr));
 const tot=days.reduce((s,x)=>s+x.c.net+x.cr,0),sol=days.reduce((s,x)=>s+x.so,0);
 $('week').innerHTML=days.map(({date,c,cr,so})=>{const dt=parseYmd(date);const booked=c.mon+c.werk||1;const st=S.days[date]?.status,ft=feiertag(date);
  return `<button class="wrow ${date===cur?'cur':''}" data-date="${date}"><span>${WD[dt.getDay()]} ${dt.getDate()}.${dt.getMonth()+1}.${st||ft?`<br><span class="st">${esc(st?STATUS[st]:ft)}</span>`:''}</span>
  <span class="wbar"><i class="a" style="width:${c.net/max*100*c.mon/booked}%"></i><i class="b" style="width:${c.net/max*100*c.werk/booked}%"></i><i style="width:${cr/max*100}%;background:var(--mute)"></i></span><b>${fmtH(c.net+cr)}</b></button>`}).join('')
  +`<div class="wrow"><span><b>Woche</b></span><span class="st">Soll ${fmtH(sol)}</span><b>${fmtH(tot)}</b></div>`;
}

/* ---------- Sheet (geführt) ---------- */
let edit=null,art='Montage',mode='now',step=0,wizard=true,tasks=[];
const STEPQ=['Welcher Auftrag?','Montage oder Werkstatt?','Ab wann?','Was machst du?'];
function setSeg(box,attr,val){box.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',b.dataset[attr]===val))}
function renderChips(){
 const all=[...new Set([...(S.settings.presets||[]),...tasks])];
 $('chips').innerHTML=all.map(t=>`<button data-t="${esc(t)}" aria-pressed="${tasks.includes(t)}">${esc(t)}</button>`).join('');
}
$('chips').onclick=ev=>{const b=ev.target.closest('button');if(!b)return;const t=b.dataset.t;
 tasks=tasks.includes(t)?tasks.filter(x=>x!==t):[...tasks,t];b.setAttribute('aria-pressed',tasks.includes(t))};
function openSheet(e,withScan){
 if(e&&isLocked(e.date)){toast(`Gesperrt – ändern geht nur ${LOCK_DAYS} Tage rückwirkend`);return}
 if(!e&&!withScan&&isLocked(cur))return;
 edit=e||null;wizard=!e;step=0;
 $('sheet').classList.toggle('all',!wizard);
 $('shTitle').textContent=e?'Eintrag bearbeiten':withScan?'Auftrag scannen':'Stunden buchen';
 $('scanbox').hidden=!!e;$('wahlbox').hidden=!!withScan||!!e&&!ohneAuftrag(e);if(!withScan)auftragWahl($('wahlListe'),$('wahlSuche'),waehleFuerBuchung);
 $('qrMsg').className='msg';$('qrMsg').textContent=withScan?'Fotografiere den QR-Code auf der Auftragskarte – nah ran, gerade halten.':'Oder den QR-Code der Auftragskarte scannen.';
 $('wahlMsg').hidden=true;confirmKey=null;
 $('eKunde').value=e?.kunde||'';$('eKdnr').value=e?.kdnr||'';$('ePos').value=e?.pos||'';$('eNote').value=e?.note||'';
 tasks=[...(e?.tasks||[])];renderChips();
 art=e?.art||lastArt();setSeg($('segArt'),'a',art);
 const isToday=cur===today();
 const isLive=e&&e.start&&!e.end&&e.hours==null;
 mode=e?(isLive?'now':'range'):(isToday?'now':'range');
 setSeg($('segMode'),'m',mode);
 $('segMode').querySelector('[data-m=now]').disabled=!isToday&&!isLive;
 $('eStart').value=e?.start||'';$('eEnd').value=e?.end||'';$('eHours').value=e?.hours!=null?String(e.hours).replace('.',','):'';
 $('eDel').hidden=!e;$('editBtns').hidden=wizard;
 updMode();showStep();
 $('sheet').hidden=false;
 if(withScan&&!e)setTimeout(startCam,50);
}
function showStep(){
 document.querySelectorAll('#sheet .step').forEach(s=>s.hidden=wizard&&+s.dataset.step!==step);
 [...$('steps').children].forEach((i,n)=>i.classList.toggle('on',n<=step));
 $('stepq').textContent=`Schritt ${step+1} von 4 · ${STEPQ[step]}`;
 $('wBack').textContent=step?'Zurück':'Abbrechen';
 $('wNext').textContent=step<3?'Weiter':(mode==='now'?'Starten':'Speichern');
 $('sheet').querySelector('.box').scrollTop=0;
}
$('wBack').onclick=()=>{if(!step){$('sheet').hidden=true;return}step--;showStep()};
$('wNext').onclick=()=>{
 if(step===0&&!$('eKunde').value.trim()&&!$('eKdnr').value.trim()&&!confirmOnce('name'))return;
 if(step===0&&!auftragOk())return;
 if(step===2&&!validTime())return;
 if(step<3){step++;showStep();return}
 save();
};
function lastArt(){const es=entriesOf(cur);return es.length?es[es.length-1].art:'Montage'}
function updMode(){
 $('rangeBox').hidden=mode!=='range';
 const r=running();
 $('nowSmall').textContent=edit&&edit===r?`Läuft seit ${edit.start} – weiter laufen lassen`:r&&r!==edit?`Startet um ${hm(new Date())} – „${r.kunde||'laufender Auftrag'}“ wird dabei beendet`:`Startet um ${hm(new Date())} und läuft, bis du stoppst`;
 $('nowNote').textContent=mode==='range'?'Entweder „Von“ und „Bis“ eintragen oder nur die Stunden.':'';
 if(wizard&&step===3)$('wNext').textContent=mode==='now'?'Starten':'Speichern';
}
$('segArt').onclick=ev=>{const b=ev.target.closest('button');if(!b)return;art=b.dataset.a;setSeg($('segArt'),'a',art);if(wizard){step=2;showStep()}};
$('segMode').onclick=ev=>{const b=ev.target.closest('button');if(!b||b.disabled)return;mode=b.dataset.m;setSeg($('segMode'),'m',mode);
 if(mode==='range'&&!$('eStart').value&&!$('eHours').value){const es=entriesOf(cur).filter(x=>x.end&&x!==edit);if(es.length)$('eStart').value=es[es.length-1].end}
 updMode();if(wizard&&mode==='now'){step=3;showStep()}};
// Von/Bis und „nur Stunden“ schließen sich aus: Wer das eine einträgt, leert das andere
$('eHours').addEventListener('input',()=>{if($('eHours').value.trim())$('eStart').value=$('eEnd').value=''});
for(const x of['eStart','eEnd'])$(x).addEventListener('input',()=>{if($(x).value)$('eHours').value=''});
$('eCancel').onclick=()=>{$('sheet').hidden=true;stopCam()};
$('sheet').onclick=ev=>{if(ev.target===$('sheet'))$('sheet').hidden=true};
$('eDel').onclick=()=>{if(!edit)return;const keep={...edit};edit.del=true;putEntry(edit);$('sheet').hidden=true;render();
 toast('Gelöscht',()=>{delete keep.del;putEntry(keep);render()})};
$('eSave').onclick=()=>{if(validTime()&&auftragOk())save()};
/** Warnt einmal, wenn Nummer/Position zu keinem angelegten Auftrag gehören */
function auftragOk(){
 const e={kunde:$('eKunde').value.trim(),kdnr:$('eKdnr').value.trim(),pos:$('ePos').value.trim()};
 if(edit&&edit.kdnr===e.kdnr&&edit.pos===e.pos)return true;
 const g=(e.kunde||e.kdnr)&&ohneAuftrag(e);return!g||confirmOnce('auftrag '+e.kdnr+'|'+e.pos,g+' Die Stunden zählen dann bei keinem Auftrag. Bitte den Auftrag aus der Liste wählen – oder nochmal tippen, um trotzdem zu buchen.');
}
function validTime(){
 if(mode!=='range')return true;
 const h=$('eHours').value.trim();
 if(h&&!(parseFloat(h.replace(',','.'))>0)){msgSheet('Bitte die Stunden als Zahl eintragen, z. B. 2,5.');return false}
 if(h&&!$('eEnd').value)return true;
 if(!$('eStart').value){msgSheet('Bitte „Von“ und „Bis“ oder nur die Stunden eintragen.');return false}
 const lief=edit&&edit.start&&!edit.end&&edit.hours==null; // bei laufender Zeit darf nur der Beginn korrigiert werden
 if(!$('eEnd').value&&!lief){msgSheet('Bitte auch „Bis“ eintragen. Arbeitest du noch daran, wähle „Ab jetzt“.');return false}
 if($('eStart').value&&$('eEnd').value&&toMin($('eEnd').value)<toMin($('eStart').value)&&!confirmOnce('end'))return false;
 return true;
}
function save(){
 if(isLocked(edit?edit.date:cur)&&!(mode==='now'&&!edit)){toast('Tag ist gesperrt');return}
 const e=edit?{...edit}:{id:uid(),date:cur,created:Date.now()};
 e.kunde=$('eKunde').value.trim();e.kdnr=$('eKdnr').value.trim();e.pos=$('ePos').value.trim();e.note=$('eNote').value.trim();e.art=art;e.tasks=[...tasks];
 verknuepfe(e,edit);
 if(mode==='now'){
  const wasLive=edit&&edit.start&&!edit.end&&edit.hours==null;
  if(!wasLive){const r=running();const now=hm(new Date());
   if(r&&r.id!==e.id){r.end=r.date===today()?now:r.end||'17:00';putEntry(r)}
   e.date=today();e.start=now;e.end=null;e.hours=null}
 }else{
  const h=$('eHours').value.trim().replace(',','.');
  e.start=$('eStart').value||null;e.end=$('eEnd').value||null;
  if(h&&!e.end)e.start=null; // nur Stunden eingetragen: eine vorgeschlagene Von-Zeit zählt dann nicht
  e.hours=!e.start&&h?Math.max(0,parseFloat(h)||0):null;
 }
 putEntry(e);
 $('sheet').hidden=true;render();toast(edit?'Gespeichert':mode==='now'?'Läuft ab '+e.start:'Gebucht');
}
let confirmKey=null;
function confirmOnce(k,text){if(confirmKey===k){confirmKey=null;return true}confirmKey=k;
 const t=k==='end'?'„Bis“ liegt vor „Von“ (über Mitternacht?). Nochmal tippen zum Bestätigen.':'Kein Kundenname und keine Nummer. Nochmal „Weiter“, um trotzdem zu buchen.';
 if(text){$('wahlMsg').hidden=false;$('wahlMsg').textContent=text;$('wahlMsg').scrollIntoView({block:'center'});return false}
 if(k==='name'){$('qrMsg').className='msg err';$('qrMsg').textContent=t}else msgSheet(t);return false}
function msgSheet(t){$('nowNote').textContent=t;$('nowNote').style.color='var(--akzent2)';setTimeout(()=>$('nowNote').style.color='',2500)}

/* ---------- QR ---------- */
function parseQR(txt){
 txt=String(txt||'').trim();const out={};
 const norm=k=>k.toLowerCase().replace(/[^a-zäöü]/g,'');
 const assign=(k,v)=>{k=norm(k);v=String(v??'').trim();if(!v)return;
  if(/^(auftrag|auftragsnr|auftragsnummer|auftrnr|auftragnr|anr|order|orderno|ordernumber)$/.test(k))out.auftrag=v;
  else if(/^(kdnr|kundennr|kundennummer|kdnummer|knr|customerno|customer(id|number)?)$/.test(k)||(k.includes('kund')&&k.includes('n')&&/nr|num/.test(k)))out.kdnr=v;
  else if(/^(pos|position|posnr|auftragspos|auftragsposition)$/.test(k)||k.startsWith('pos'))out.pos=v;
  else if(/^(kunde|kundenname|name|firma|customer|customername)$/.test(k))out.kunde=v;
};
 try{const j=JSON.parse(txt);if(j&&typeof j==='object'){for(const k in j)assign(k,j[k]);if(out.kunde||out.kdnr||out.auftrag)return finish(out)}}catch(e){}
 if(/[=:]/.test(txt)){txt.split(/[;\n|&]+/).forEach(p=>{const m=p.match(/^\s*([^=:]+?)\s*[=:]\s*(.*)$/);if(m)assign(m[1],m[2])});if(out.kunde||out.kdnr||out.auftrag||out.pos)return finish(out)}
 const parts=txt.split(/[;\n|\t]+|,(?=\s*\S)/).map(s=>s.trim()).filter(Boolean);
 if(parts.length>=2){
  const numIdx=parts.findIndex(p=>/^[a-z]{0,4}[-\/ ]?\d[\d\-\/.]{2,}$/i.test(p));
  if(numIdx>=0){out.kdnr=parts[numIdx];const rest=parts.filter((_,i)=>i!==numIdx);
   const nameIdx=rest.findIndex(p=>/[a-zäöüß]{2,}/i.test(p));if(nameIdx>=0){out.kunde=rest[nameIdx];rest.splice(nameIdx,1)}
   if(rest.length)out.pos=rest[0].replace(/^pos\.?\s*/i,'')}
  else{out.kunde=parts[0];out.kdnr=parts[1];if(parts[2])out.pos=parts[2]}
  return finish(out)}
 out.kunde=txt;return finish(out);
 function finish(o){if(o.auftrag)o.kdnr=o.auftrag;delete o.auftrag;return o} // Feld kdnr = Auftragsnummer
}
function applyQR(txt){
 const o=parseQR(txt);
 if(o.kunde)$('eKunde').value=o.kunde;if(o.kdnr)$('eKdnr').value=o.kdnr;if(o.pos)$('ePos').value=o.pos;
 $('qrMsg').className='msg ok';$('qrMsg').textContent='Erkannt: '+[o.kunde,o.kdnr&&'Auftr. '+o.kdnr,o.pos&&'Pos. '+o.pos].filter(Boolean).join(' · ')+'. Bitte kurz prüfen.';
 $('qrText').value=txt;
}
async function decodeFile(file){
 $('qrMsg').className='msg';$('qrMsg').textContent='Lese QR-Code…';
 try{
  const bmp=await createImageBitmap(file);
  if('BarcodeDetector'in window){try{const bd=new BarcodeDetector({formats:['qr_code']});const r=await bd.detect(bmp);if(r[0]){applyQR(r[0].rawValue);return}}catch(e){}}
  for(const maxSide of[1000,1600,600]){
   const sc=Math.min(1,maxSide/Math.max(bmp.width,bmp.height));const w=Math.round(bmp.width*sc),h=Math.round(bmp.height*sc);
   const cv=document.createElement('canvas');cv.width=w;cv.height=h;const cx=cv.getContext('2d',{willReadFrequently:true});cx.drawImage(bmp,0,0,w,h);
   const img=cx.getImageData(0,0,w,h);const r=window.jsQR&&jsQR(img.data,w,h,{inversionAttempts:'attemptBoth'});
   if(r&&r.data){applyQR(r.data);return}
  }
  throw new Error('nf');
 }catch(e){$('qrMsg').className='msg err';$('qrMsg').textContent='Kein QR-Code gefunden. Nochmal näher und schärfer fotografieren – oder unten von Hand eintragen.'}
}
$('qrFile').onchange=ev=>{const f=ev.target.files[0];if(f)decodeFile(f);ev.target.value=''};
$('qrApply').onclick=()=>applyQR($('qrText').value);
$('qrDemo').onclick=()=>applyQR('AuftrNr=24-1187;Kunde=Schreinerei Bauer GmbH;Pos=3');

/* ---------- Events Hauptansicht ---------- */
$('bScan').onclick=()=>openSheet(null,true);
$('bHand').onclick=()=>openSheet(null,false);
$('list').onclick=ev=>{const b=ev.target.closest('.card');if(b)openSheet(S.entries[b.dataset.id])};
$('prev').onclick=()=>{const d=parseYmd(cur);d.setDate(d.getDate()-1);cur=ymd(d);render()};
$('next').onclick=()=>{const d=parseYmd(cur);d.setDate(d.getDate()+1);cur=ymd(d);render()};
$('day').onchange=()=>{if($('day').value){cur=$('day').value;render()}};
$('week').onclick=ev=>{const b=ev.target.closest('[data-date]');if(b){cur=b.dataset.date;render()}};
function editPause(fn){if(isLocked(cur)){toast('Tag ist gesperrt');render();return}const d=dayObj(cur);const nd={...d,pauses:d.pauses.map(p=>({...p}))};fn(nd);putDay(nd);render()}
$('dStatus').onchange=()=>editPause(d=>{d.status=$('dStatus').value;if(d.status!=='urlaub_std')delete d.statusH});
$('dStatusH').onchange=()=>editPause(d=>{d.statusH=num($('dStatusH').value)});
$('pauses').addEventListener('change',ev=>{const row=ev.target.closest('.prow');if(!row)return;const id=row.dataset.p;
 editPause(d=>{const p=d.pauses.find(x=>x.id===id);if(!p)return;
  if(ev.target.type==='checkbox')p.on=ev.target.checked;else if(ev.target.type==='time'){p.start=ev.target.value;p.on=true}else{p.min=Math.max(0,parseInt(ev.target.value)||0);p.on=true}})});
$('pauses').addEventListener('click',ev=>{
 if(ev.target.id==='addPause'){editPause(d=>d.pauses.push({id:uid(),label:'Pause',start:hm(new Date()),min:10,on:true}));return}
 if(ev.target.classList.contains('x')){const id=ev.target.closest('.prow').dataset.p;editPause(d=>{d.pauses=d.pauses.filter(p=>p.id!==id)})}});
/* ---------- Kopieren / Senden ---------- */
async function copy(t,label){try{await navigator.clipboard.writeText(t);toast(label+' kopiert')}catch(e){
 const ta=document.createElement('textarea');ta.value=t;document.body.appendChild(ta);ta.select();try{document.execCommand('copy');toast(label+' kopiert')}catch(_){toast('Kopieren nicht möglich')}ta.remove()}}
$('bCopy').onclick=()=>copy(reportText(cur,dayCalc(cur)),'Bericht');
if(navigator.share)$('bShare').hidden=false;
$('bShare').onclick=()=>navigator.share({title:'Stundenbericht',text:reportText(cur,dayCalc(cur))}).catch(()=>{});
$('bCsv').onclick=()=>copy(csvText(cur,dayCalc(cur)),'CSV');
$('bWeekCopy').onclick=()=>copy(weekDays().map(d=>reportText(d,dayCalc(d))).join('\n\n———\n\n'),'Woche');
$('bSend').onclick=$('tagSenden').onclick=()=>sendDay(cur,false);
const pausenStr=c=>!c.rows.length?'':c.d.pauses.filter(p=>p.on).map(p=>`${p.label} ${p.min} Min.`).join(', ');
const statusStr=date=>{const d=S.days[date];return d?.status?STATUS[d.status]+(d.status==='urlaub_std'?' '+fmtD(num(d.statusH))+' Std.':''):''};
function diffReport(prev,nw){
 const L=[],P=prev.rows||[],N=nw.rows||[];
 const v=x=>x===''||x==null?'–':typeof x==='number'?fmtD(x):x;
 const desc=r=>`${r.kunde||'Ohne Namen'} (Auftr. ${r.kdnr||'–'}, Pos. ${r.pos||'–'})`;
 const full=r=>`${desc(r)}, ${r.art}, ${r.von?r.von+'–'+(r.bis||'?'):'ohne Uhrzeit'}, ${fmtD(r.std)} Std.${r.taet?', '+r.taet:''}`;
 const F=[['kunde','Kunde'],['kdnr','Auftr.-Nr.'],['pos','Pos.'],['art','Art'],['von','Von'],['bis','Bis'],['std','Std.'],['taet','Tätigkeit']];
 const used=new Set();
 N.forEach((n,i)=>{let p=P.find(x=>x.id&&x.id===n.id);if(!p&&!P.some(x=>x.id)&&P[i])p=P[i];
  if(!p){L.push('Neu: '+full(n));return}used.add(p);
  const ch=F.filter(([k])=>String(p[k]??'')!==String(n[k]??'')).map(([k,l])=>`${l} ${v(p[k])} → ${v(n[k])}`);
  if(ch.length)L.push(`${desc(n)}: ${ch.join(', ')}`)});
 P.filter(p=>!used.has(p)).forEach(p=>L.push('Gelöscht: '+full(p)));
 if((prev.pausen||'')!==(nw.pausen||''))L.push(`Pausen: ${prev.pausen||'keine'} → ${nw.pausen||'keine'}`);
 if((prev.status||'')!==(nw.status||''))L.push(`Abwesenheit: ${prev.status||'keine'} → ${nw.status||'keine'}`);
 if(+prev.netto!==+nw.netto)L.push(`Gesamt: ${fmtD(+prev.netto||0)} → ${fmtD(+nw.netto||0)} Std.`);
 return L;
}
let sending=false;
async function sendDay(date,auto){
 const c=dayCalc(date);
 if(!auto){
  if(!S.settings.name){toast('Bitte erst deinen Namen in den Optionen eintragen');show('setup');$('sName').focus();return}
  if(running()&&date===today()){toast('Es läuft noch ein Auftrag – erst beenden');return}
  if(isLocked(date)&&!S.days[date]?.sent){toast('Tag ist gesperrt');return}
  if(!navigator.onLine){toast('Kein Netz – wird automatisch gesendet, sobald wieder Netz da ist');markOpen(date);return}
  $('bSend').disabled=true;$('sendState').textContent='Sende…';
 }
 if(!sb||!me)return;
 if(!navigator.onLine){markOpen(date);return}
 if(sending){setTimeout(()=>sendDay(date,auto),800);return}
 sending=true;
 try{
  await flush();
  const got=await sb.from('reports').select('data').eq('user_id',me).eq('date',date).maybeSingle();if(got.error)throw got.error;
  const prev=got.data?.data;
  const nw={text:reportText(date,c),rows:rowsOf(c),netto:+(c.net/60).toFixed(2),gutschrift:+(creditMin(date)/60).toFixed(2),
   status:statusStr(date),pausen:pausenStr(c),gesendet:Date.now(),name:S.settings.name};
  for(const n of nw.rows)if(!n.aid){const p=(prev?.rows||[]).find(x=>x.id===n.id);if(p?.aid&&p.kdnr===n.kdnr&&p.pos===n.pos)n.aid=p.aid} // Zuordnung durch den Chef behalten
  const changes=prev?diffReport(prev,nw):[];
  if(prev&&!changes.length){
   nw.erledigt=!!prev.erledigt;nw.geaendert=!!prev.geaendert;nw.aenderungen=prev.aenderungen||[];nw.seenAt=prev.seenAt||0;
  }else{
   nw.erledigt=false;nw.geaendert=!!prev;nw.seenAt=prev?.seenAt||0;
   nw.aenderungen=prev?[...(prev.aenderungen||[]),{t:Date.now(),list:changes,nachUebertragung:!!prev.erledigt}].slice(-20):[];
  }
  const up=await sb.from('reports').upsert({user_id:me,date,data:nw},{onConflict:'user_id,date'});if(up.error)throw up.error;
  putDay({...dayObj(date),sent:Date.now(),sentChanged:false},true);render();
  if(!auto)toast(changes.length?'Änderungen an Chef gesendet':'An Chef gesendet');
  else if(changes.length)toast('Chef wurde über die Änderung informiert');
 }catch(e){console.warn(e);markOpen(date);if(!auto){toast('Senden hat nicht geklappt – wird später nochmal versucht');$('sendState').textContent='Senden hat nicht geklappt ('+(e.message||'Fehler')+'). Es wird später automatisch nochmal versucht.'}}
 sending=false;if(!auto)$('bSend').disabled=false;
}
const resendT={};
function touched(date){
 const d=S.days[date];if(!d?.sent||!sb)return;
 markOpen(date);
 clearTimeout(resendT[date]);resendT[date]=setTimeout(()=>sendDay(date,true),1500);
}
function markOpen(date){const d=S.days[date];if(d&&d.sent&&!d.sentChanged){d.sentChanged=true;saveLocal()}}
function resendOpen(){for(const d of Object.values(S.days))if(d.sent&&d.sentChanged&&!isLocked(d.date))sendDay(d.date,true)}

/* ---------- Chef-Ansicht ---------- */
let emps=[];
function chefWeek(){
 const days=weekDays();
 return emps.map(x=>({...x,days:days.filter(d=>x.tage?.[d]).map(d=>({date:d,...x.tage[d]}))})).filter(x=>x.days.length)
  .sort((a,b)=>(a.name||'').localeCompare(b.name||''));
}
const dLabel=date=>{const dt=parseYmd(date);return `${WD[dt.getDay()]} ${dt.getDate()}.${dt.getMonth()+1}.`};
const tStr=t=>new Date(t).toLocaleString('de-DE',{day:'numeric',month:'numeric',hour:'2-digit',minute:'2-digit'});
function chefBadge(){
 let n=0;for(const x of emps)for(const k in x.tage||{}){const d=x.tage[k];if(d.geaendert||!d.erledigt)n++}
 $('navChefT').textContent=n?`Chef · ${n}`:'Chef';
}
function renderChef(){
 chefBadge();
 if($('v-chef').hidden)return;
 if(chefSince&&weekDays()[0]<chefSince){loadChef(weekDays()[0]);return}
 // Änderungen (alle Wochen)
 const ch=[];for(const x of emps)for(const k in x.tage||{}){const d=x.tage[k];if(d.geaendert)ch.push({x,date:k,d})}
 ch.sort((a,b)=>(b.d.gesendet||0)-(a.d.gesendet||0));
 $('chefChanges').innerHTML=ch.length?`<h2>Neue Änderungen</h2>`+ch.map(({x,date,d})=>{
  const items=(d.aenderungen||[]).filter(a=>a.t>(d.seenAt||0));
  return `<div class="chg"><h4><span>${esc(x.name||'Ohne Namen')} · ${dLabel(date)}</span><span class="when">${items.some(a=>a.nachUebertragung)?'nach Übertragung · ':''}${items.length?tStr(items[items.length-1].t):''}</span></h4>
   ${items.map(a=>`<div class="when">geändert ${tStr(a.t)}</div><ul>${a.list.map(l=>`<li>${esc(l)}</li>`).join('')}</ul>`).join('')}
   <div class="btns" style="margin-top:4px"><button class="btn" data-seen="${esc(x.id)}|${esc(date)}">Gesehen</button><button class="btn" data-goto="${esc(date)}">Zum Tag</button></div></div>`}).join(''):'';
 const days=weekDays(),a=parseYmd(days[0]),b=parseYmd(days[days.length-1]);
 const kw=(d=>{const t=new Date(d);t.setDate(t.getDate()+3-((t.getDay()+6)%7));const y=new Date(t.getFullYear(),0,4);return 1+Math.round(((t-y)/864e5-3+((y.getDay()+6)%7))/7)})(a);
 $('chefTitle').textContent=`Eingang KW ${kw} · ${a.getDate()}.${a.getMonth()+1}. – ${b.getDate()}.${b.getMonth()+1}.`;
 const list=chefWeek();
 const tot=list.reduce((s,x)=>s+x.days.reduce((t,d)=>t+(+d.netto||0)+(+d.gutschrift||0),0),0);
 const open=list.reduce((s,x)=>s+x.days.filter(d=>!d.erledigt).length,0);
 $('chefSum').innerHTML=`<div><b>${list.length}</b><span>Mitarbeiter</span></div><div><b>${fmtD(tot)}</b><span>Std. gesamt</span></div><div><b>${open}</b><span>Tage offen</span></div>`;
 $('chefList').innerHTML=list.length?list.map(x=>{
  const sum=x.days.reduce((t,d)=>t+(+d.netto||0)+(+d.gutschrift||0),0);
  return `<div class="emp"><h4><span>${esc(x.name||'Ohne Namen')}</span><span>${esc(fmtD(sum))} Std.</span></h4>${x.days.map(d=>{
   const st=d.geaendert?'<span class="badge chg">geändert</span>':d.erledigt?'<span class="badge ok">übertragen</span>':'<span class="badge">neu</span>';
   return `<div class="dayrow"><div class="dayhead"><b>${dLabel(d.date)} · ${esc(fmtD(+d.netto||0))} Std.${d.status?' · '+esc(d.status):''}</b>${st}
   <label><input type="checkbox" data-done="${esc(x.id)}|${esc(d.date)}" ${d.erledigt?'checked':''}>übertragen</label></div>
   ${Array.isArray(d.rows)&&d.rows.length?`<table class="stack"><thead><tr><th>Kunde</th><th>Auftr.-Nr.</th><th>Pos.</th><th>Art</th><th>Zeit</th><th>Std.</th><th>Tätigkeit</th></tr></thead><tbody>${d.rows.map(r=>`<tr><td data-l="Kunde">${esc(r.kunde)}</td><td data-l="Auftr.-Nr.">${esc(r.kdnr)}</td><td data-l="Pos.">${esc(r.pos)}</td><td data-l="Art">${esc(r.art)}</td><td data-l="Zeit">${r.von?esc(r.von)+'–'+esc(r.bis||''):''}</td><td data-l="Std." class="n">${esc(fmtD(+r.std||0))}</td><td data-l="Tätigkeit">${esc(r.taet)}</td></tr>`).join('')}</tbody></table>`:d.status?'':`<pre style="white-space:pre-wrap;font:14px/1.5 ui-monospace,monospace;margin:6px 0 0">${esc(d.text)}</pre>`}
   ${d.pausen?`<p class="note" style="margin:4px 0 0">Pausen: ${esc(d.pausen)}</p>`:''}
   ${(d.aenderungen||[]).length?`<details><summary>Änderungsverlauf (${d.aenderungen.length})</summary>${d.aenderungen.slice().reverse().map(a=>`<div class="when">${tStr(a.t)}${a.nachUebertragung?' · nach Übertragung':''}</div><ul>${a.list.map(l=>`<li>${esc(l)}</li>`).join('')}</ul>`).join('')}</details>`:''}</div>`}).join('')}</div>`}).join('')
  :'<div class="empty">Für diese Woche ist noch nichts eingegangen.</div>';
}
function chefCsv(){
 const L=[CSVHEAD];
 for(const x of chefWeek())for(const d of x.days){for(const r of(d.rows||[]))L.push(csvLine(d.date,x.name,r));
  if(d.status&&+d.gutschrift)L.push(csvLine(d.date,x.name,{kunde:'',kdnr:'',pos:'',art:d.status,von:'',bis:'',std:+d.gutschrift,taet:''}))}
 return L.join('\r\n');
}
async function patchDay(id,date,fn){
 const got=await sb.from('reports').select('data').eq('user_id',id).eq('date',date).single();if(got.error)throw got.error;
 const up=await sb.from('reports').update({data:fn({...got.data.data})}).eq('user_id',id).eq('date',date);if(up.error)throw up.error;
 loadChef();
}
$('chefList').addEventListener('change',async ev=>{
 const cb=ev.target.closest('[data-done]');if(!cb)return;const[id,date]=cb.dataset.done.split('|');
 try{await patchDay(id,date,d=>({...d,erledigt:cb.checked,geaendert:false,seenAt:Date.now()}))}
 catch(e){cb.checked=!cb.checked;toast('Konnte nicht speichern')}
});
$('chefChanges').addEventListener('click',async ev=>{
 const g=ev.target.closest('[data-goto]');if(g){cur=g.dataset.goto;render();return}
 const b=ev.target.closest('[data-seen]');if(!b)return;const[id,date]=b.dataset.seen.split('|');
 try{await patchDay(id,date,d=>({...d,geaendert:false,seenAt:Date.now()}))}catch(e){toast('Konnte nicht speichern')}
});
$('cCsv').onclick=()=>copy(chefCsv(),'CSV');
$('cReload').onclick=()=>loadChef();
function download(name,text){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text],{type:'text/csv;charset=utf-8'}));a.download=name;document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},1000)}
$('cDl').onclick=()=>{const days=weekDays();download(`Stunden_${days[0]}_bis_${days[days.length-1]}.csv`,'\ufeff'+chefCsv())};
let team=[],chefSince=null,chefT=null,chefChan=null;
async function loadChef(from){
 if(!sb||myRole!=='chef')return;
 const since=from&&(!chefSince||from<chefSince)?from:(chefSince||addDays(today(),-70));
 try{
  const[rp,pf]=await Promise.all([fetchAll(()=>sb.from('reports').select('user_id,date,data').gte('date',since)),sb.from('profiles').select('*').order('name')]);
  if(pf.error)throw pf.error;
  team=pf.data;chefSince=since;
  const nm={};team.forEach(t=>nm[t.id]=t.name||t.email);
  const m={};for(const r of rp){(m[r.user_id]??={id:r.user_id,name:nm[r.user_id]||r.data.name||'Ohne Namen',tage:{}}).tage[r.date]=r.data}
  emps=Object.values(m);renderChef();renderTeam();if(route.v==='start')renderStart();
 }catch(e){console.warn(e);toast('Chef-Ansicht konnte nicht laden')}
}
function startChef(){
 $('navChef').hidden=false;loadChef();
 if(!chefChan)chefChan=sb.channel('reports-chef').on('postgres_changes',{event:'*',schema:'public',table:'reports'},()=>{clearTimeout(chefT);chefT=setTimeout(()=>loadChef(),800)}).subscribe();
}
function renderTeam(){
 if(!$('team'))return;
 $('team').innerHTML=team.map(t=>`<div class="tm-row" data-id="${esc(t.id)}"><div><b>${esc(t.name||'Ohne Namen')}</b><div class="note" style="margin:0">${esc(t.email||'')}</div></div>
  <select data-role aria-label="Rolle von ${esc(t.name||t.email)}"><option value="mitarbeiter" ${t.role==='mitarbeiter'?'selected':''}>Mitarbeiter</option><option value="chef" ${t.role==='chef'?'selected':''}>Chef</option></select>
  <button class="btn" data-pw>Passwort</button>
  ${t.role==='chef'?'':`<label class="frei"><input type="checkbox" data-frei ${t.approved?'checked':''}>Darf Kunden und Aufträge sehen</label>`}</div>`).join('')||'<p class="note">Noch niemand registriert.</p>';
}

/* ---------- Einstellungen ---------- */
const SF={sName:'name',sBoss:'boss',sBf:'bf',sBfMin:'bfMin',sMi:'mi',sMiMin:'miMin',sSollMoDo:'sollMoDo',sSollFr:'sollFr',sUrlaub:'urlaub',sUrlaubRest:'urlaubRest',sKontoStart:'kontoStart',sKontoUe:'kontoUe'};
function fillSettings(){for(const id in SF)$(id).value=S.settings[SF[id]]??'';renderPresets();$('sollNote').textContent=`Ergibt ${fmtD(num(S.settings.sollMoDo)*4+num(S.settings.sollFr))} Std. pro Woche.`}
for(const id in SF)$(id).addEventListener('change',()=>{S.settings[SF[id]]=$(id).type==='number'?num($(id).value):$(id).value.trim();putSettings();fillSettings();render()});
function renderPresets(){
 $('presets').innerHTML=(S.settings.presets||[]).map((p,i)=>`<div class="presetrow"><input value="${esc(p)}" data-i="${i}" aria-label="Tätigkeit ${i+1}" id="pr_${i}"><button data-del="${i}" aria-label="Löschen">×</button></div>`).join('');
}
$('presets').addEventListener('change',ev=>{const i=ev.target.dataset.i;if(i==null)return;const v=ev.target.value.trim();const a=[...S.settings.presets];if(v)a[i]=v;else a.splice(i,1);S.settings.presets=a;putSettings();renderPresets()});
$('presets').addEventListener('click',ev=>{const i=ev.target.dataset.del;if(i==null)return;const a=[...S.settings.presets];a.splice(i,1);S.settings.presets=a;putSettings();renderPresets()});
const addP=()=>{const v=$('newPreset').value.trim();if(!v)return;S.settings.presets=[...(S.settings.presets||[]),v];$('newPreset').value='';putSettings();renderPresets()};
$('addPreset').onclick=addP;$('newPreset').addEventListener('keydown',e=>{if(e.key==='Enter')addP()});

/* ---------- Toast ---------- */
let tT=null;
function toast(t,undo){const el=$('toast');el.innerHTML=esc(t)+(undo?' <button class="btn" style="min-height:34px;margin-left:8px" id="tUndo">Rückgängig</button>':'');el.hidden=false;
 if(undo)$('tUndo').onclick=()=>{undo();el.hidden=true};clearTimeout(tT);tT=setTimeout(()=>el.hidden=true,undo?5000:2200)}

setInterval(()=>{if(me&&(running()||cur===today())){render();if(route.v==='start')renderStart()}},30000);

/* ---------- Team (Chef) ---------- */
$('team').addEventListener('change',async ev=>{
 const fr=ev.target.closest('[data-frei]');
 if(fr){const r=await sb.from('profiles').update({approved:fr.checked}).eq('id',fr.closest('.tm-row').dataset.id);
  if(r.error){fr.checked=!fr.checked;toast('Konnte nicht speichern')}else{if(!fr.checked)leuteAblehnen(fr.closest('.tm-row').dataset.id);toast(fr.checked?'Freigeschaltet':'Zugriff entzogen')}loadChef();return}
 const sel=ev.target.closest('[data-role]');if(!sel)return;const id=sel.closest('.tm-row').dataset.id;
 const r=await sb.from('profiles').update({role:sel.value}).eq('id',id);
 if(r.error){toast(r.error.message.includes('mindestens')?'Es muss mindestens einen Chef geben':'Rolle konnte nicht geändert werden');loadChef();return}
 toast('Rolle geändert');if(id===me){myRole=sel.value;if(myRole!=='chef'){$('navChef').hidden=true;betriebStart();show('start')}}loadChef();
});
$('team').addEventListener('click',ev=>{
 const b=ev.target.closest('[data-pw]');if(!b)return;const row=b.closest('.tm-row');
 if(row.querySelector('.pwbox'))return;
 row.insertAdjacentHTML('beforeend',`<div class="pwbox"><input type="text" placeholder="Neues Passwort (min. 6 Zeichen)" autocomplete="off" aria-label="Neues Passwort"><button class="btn pri">Setzen</button></div>`);
 const box=row.querySelector('.pwbox');box.querySelector('input').focus();
 box.querySelector('button').onclick=async()=>{const pw=box.querySelector('input').value;
  const r=await sb.rpc('chef_set_password',{target:row.dataset.id,new_password:pw});
  if(r.error){toast(r.error.message.includes('6')?'Mindestens 6 Zeichen':'Konnte nicht setzen');return}
  box.remove();toast('Neues Passwort gesetzt – bitte dem Mitarbeiter sagen')};
});

/* ---------- Kamera-Scanner ---------- */
let stream=null,scanT=null,detector=null;
async function startCam(){
 if(!navigator.mediaDevices?.getUserMedia){$('qrFile').click();return}
 try{stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1280}},audio:false})}
 catch(e){$('qrMsg').className='msg err';$('qrMsg').textContent='Kamera nicht erlaubt – nimm stattdessen ein Foto auf.';return}
 $('cam').hidden=false;const v=$('camVideo');v.srcObject=stream;try{await v.play()}catch(e){}
 if('BarcodeDetector'in window){try{detector=new BarcodeDetector({formats:['qr_code']})}catch(e){detector=null}}
 const cv=document.createElement('canvas'),cx=cv.getContext('2d',{willReadFrequently:true});
 const tick=async()=>{
  if(!stream)return;
  if(v.readyState>=2){
   let txt=null;
   if(detector){try{const r=await detector.detect(v);if(r[0])txt=r[0].rawValue}catch(e){detector=null}}
   if(!txt&&window.jsQR){const sc=Math.min(1,720/Math.max(v.videoWidth,v.videoHeight));cv.width=Math.round(v.videoWidth*sc);cv.height=Math.round(v.videoHeight*sc);
    cx.drawImage(v,0,0,cv.width,cv.height);const r=jsQR(cx.getImageData(0,0,cv.width,cv.height).data,cv.width,cv.height,{inversionAttempts:'dontInvert'});if(r&&r.data)txt=r.data}
   if(txt){stopCam();navigator.vibrate?.(60);applyQR(txt);return}
  }
  scanT=setTimeout(tick,200);
 };
 tick();
}
function stopCam(){clearTimeout(scanT);if(stream){stream.getTracks().forEach(t=>t.stop());stream=null}$('cam').hidden=true}
$('camStop').onclick=stopCam;
$('camPhoto').onclick=()=>{stopCam();$('qrFile').click()};
$('qrCam').onclick=startCam;

/* ---------- Installieren ---------- */
let installEvt=null;
const isIOS=/iphone|ipad|ipod/i.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
const standalone=matchMedia('(display-mode: standalone)').matches||navigator.standalone;
function installUI(){
 for(const id of['aInstall','sInstall']){const el=$(id);if(!el)continue;
  if(standalone){el.innerHTML='';continue}
  el.innerHTML=installEvt?`<button class="btn pri" data-install>App installieren</button>`
   :isIOS?`<p class="note">Als App installieren: unten auf <b>Teilen</b> tippen (Quadrat mit Pfeil) → <b>Zum Home-Bildschirm</b>.</p>`
   :`<p class="note">Als App installieren: im Browser-Menü (⋮) auf <b>App installieren</b> bzw. <b>Zum Startbildschirm hinzufügen</b> tippen.</p>`}
}
addEventListener('beforeinstallprompt',e=>{e.preventDefault();installEvt=e;installUI()});
addEventListener('appinstalled',()=>{installEvt=null;installUI();toast('App installiert')});
document.addEventListener('click',async e=>{if(!e.target.closest('[data-install]')||!installEvt)return;installEvt.prompt();await installEvt.userChoice;installEvt=null;installUI()});
if('serviceWorker'in navigator&&location.protocol==='https:')navigator.serviceWorker.register('sw.js').catch(()=>{});

/* ---------- Anmeldung ---------- */
let authMode='login';
function showAuth(msg,err){
 $('auth').hidden=false;$('app').hidden=true;
 $('aName').parentElement.hidden=authMode!=='register';$('aMail').parentElement.hidden=authMode==='newpw';
 $('aTitle').textContent=authMode==='register'?'Konto anlegen':authMode==='newpw'?'Neues Passwort':'Anmelden';
 $('aGo').textContent=authMode==='register'?'Registrieren':authMode==='newpw'?'Passwort speichern':'Anmelden';
 $('aSwitch').textContent=authMode==='register'?'Ich habe schon ein Konto – anmelden':'Neu hier? Konto anlegen';
 $('aSwitch').hidden=authMode==='newpw';
 $('aMsg').textContent=msg||'';$('aMsg').className=msg?'msg'+(err?' err':' ok'):'';
 installUI();
}
$('aSwitch').onclick=()=>{authMode=authMode==='register'?'login':'register';showAuth()};
$('aForm').addEventListener('submit',async e=>{
 e.preventDefault();if(!sb)return;
 const mail=$('aMail').value.trim(),pw=$('aPass').value,name=$('aName').value.trim();
 $('aGo').disabled=true;
 try{
  if(authMode==='register'){
   if(!name){showAuth('Bitte deinen Namen eintragen.',true);return}
   const r=await sb.auth.signUp({email:mail,password:pw,options:{data:{name},emailRedirectTo:location.href.split('#')[0]}});
   if(r.error)throw r.error;
   if(!r.data.session){authMode='login';showAuth('Konto angelegt. Bitte bestätige den Link in deiner E-Mail und melde dich dann an.');return}
   sessionStorage.setItem('betriebsheft-neuername',name);
  }else if(authMode==='newpw'){
   const r=await sb.auth.updateUser({password:pw});if(r.error)throw r.error;authMode='login';toast('Passwort geändert');
  }else{
   const r=await sb.auth.signInWithPassword({email:mail,password:pw});if(r.error)throw r.error;
  }
 }catch(err){
  const m=err.message||'';
  showAuth(/invalid login/i.test(m)?'E-Mail oder Passwort falsch.':/already registered/i.test(m)?'Diese E-Mail hat schon ein Konto – bitte anmelden.':/at least 6|password/i.test(m)?'Das Passwort muss mindestens 6 Zeichen haben.':/confirm/i.test(m)?'Bitte erst den Bestätigungslink in deiner E-Mail öffnen.':'Das hat nicht geklappt: '+m,true);
 }finally{$('aGo').disabled=false}
});
$('bLogout').onclick=async()=>{if(Object.keys(OB).length&&navigator.onLine)await flush();await sb.auth.signOut()};
async function onLogin(session){
 if(me===session.user.id)return;
 me=session.user.id;myEmail=session.user.email||'';
 loadLocal();
 const nn=sessionStorage.getItem('betriebsheft-neuername');if(nn&&!S.settings.name){S.settings.name=nn;sessionStorage.removeItem('betriebsheft-neuername')}
 $('auth').hidden=true;$('app').hidden=false;$('sMail').textContent=myEmail;
 cur=today();fillSettings();render();syncInfo();installUI();betriebLokal();show('start');
 try{await loadServer();fillSettings();render();await flush();resendOpen();if(myRole==='chef')startChef();await betriebStart()}
 catch(e){console.warn(e);toast(navigator.onLine?'Konnte nicht mit dem Server abgleichen':'Offline – deine Daten werden später abgeglichen')}
}
function onLogout(){
 me=null;myRole='mitarbeiter';myAktiv=false;emps=[];team=[];chefSince=null;$('navChef').hidden=true;
 if(chefChan){sb.removeChannel(chefChan);chefChan=null}
 S={entries:{},days:{},settings:{...DEF_SETTINGS}};OB={};betriebEnde();show('start');authMode='login';showAuth();
}
