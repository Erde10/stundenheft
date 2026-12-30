'use strict';
/* Betriebsheft-Teil: Kunden, Aufträge (= Positionen), Rechnungsablage, Auftragsabschluss.
   Nutzt $, esc, S, sb, me, toast … aus stunden.js */

/* ---------- Kleine Helfer ---------- */
const ziff=s=>String(s??'').replace(/\D/g,'');
const posNorm=p=>String(p??'').trim().toLowerCase().replace(/^pos(ition)?\.?\s*/,'').replace(/^0+(?=.)/,'');
const eur=n=>n.toLocaleString('de-DE',{style:'currency',currency:'EUR'});
const dDe=s=>s?s.split('-').reverse().join('.'):'';
const cent=n=>Math.round(n*100)/100;
/** "1.234,56" / "1234,56" / "12.50" -> Zahl; leer -> null; Unsinn -> NaN */
function geld(s){
 s=String(s??'').replace(/[€\s]/g,'');if(!s)return null;
 if(s.includes(','))s=s.replace(/\./g,'').replace(',','.');
 else if(/^-?\d{1,3}(\.\d{3})+$/.test(s))s=s.replace(/\./g,'');
 return /^-?\d+(\.\d+)?$/.test(s)?cent(+s):NaN;
}
const geldEin=n=>n==null?'':(+n).toFixed(2).replace('.',',');
const neueId=()=>crypto.randomUUID?crypto.randomUUID():'10000000-1000-4000-8000-100000000000'.replace(/[018]/g,c=>(+c^crypto.getRandomValues(new Uint8Array(1))[0]&15>>+c/4).toString(16));
const chef=()=>myRole==='chef';

/* ---------- Daten ---------- */
const LEER=()=>({kunden:[],auftraege:[],betrieb:{},artikel:[],lieferanten:[]});
let B=LEER(),bFehler='',bGeladen=false;
let KD={}; // je Kunde: {belege,stunden,abschluss,fehler}
const bKey=()=>'betriebsheft.'+me;
const kundeVon=id=>B.kunden.find(k=>k.id===id);
const auftragVon=id=>B.auftraege.find(a=>a.id===id);
const auftraegeVon=kid=>B.auftraege.filter(a=>a.kunde_id===kid).sort((a,b)=>a.pos.localeCompare(b.pos,'de',{numeric:true}));
const STAT={offen:'offen',fertig:'fertig',abgerechnet:'abgerechnet'};
const statTag=a=>`<span class="badge st-${a.status}">${STAT[a.status]}</span>`;
const auftragName=a=>a.titel||'Position '+a.pos;

function bSpeichern(){try{localStorage.setItem(bKey(),JSON.stringify({kunden:B.kunden,auftraege:B.auftraege,lieferanten:B.lieferanten}))}catch(e){}}
function betriebLokal(){ // sofort nach dem Anmelden, auch ohne Netz
 B=LEER();KD={};bGeladen=false;bFehler='';
 try{const o=JSON.parse(localStorage.getItem(bKey())||'null');if(o){B.kunden=o.kunden||[];B.auftraege=o.auftraege||[];B.lieferanten=o.lieferanten||[]}}catch(e){}
}
async function betriebStart(){
 $('saetze').hidden=!chef();
 await qLaden();await betriebLaden();belegeSenden();liveStart();
}
function betriebEnde(){
 liveEnde();
 // Kundendaten nicht auf dem Gerät liegen lassen
 for(const k of Object.keys(localStorage))if(k.startsWith('betriebsheft.'))localStorage.removeItem(k);
 B=LEER();KD={};Q=[];bGeladen=false;$('bogen').hidden=true;$('saetze').hidden=true;
}
async function betriebLaden(still){
 if(!sb||!me)return;const wer=me,vorher=still===true&&JSON.stringify(B);
 try{
  const[k,a,ar,li,pr,b]=await Promise.all([
   fetchAll(()=>sb.from('kunden').select('*').order('nr',{ascending:false})),
   fetchAll(()=>sb.from('auftraege').select('*').order('created_at',{ascending:false}).order('id')),
   fetchAll(()=>sb.from('artikel').select('*').order('sort').order('id')),fetchAll(()=>sb.from('lieferanten').select('*').order('sort').order('id')),
   chef()?fetchAll(()=>sb.from('artikel_preise').select('*').order('artikel_id')):[],
   chef()?sb.from('betrieb').select('*').eq('id',1).maybeSingle():{data:null}]);
  if(wer!==me)return;
  if(b.error)throw b.error;
  const px=new Map(pr.map(p=>[p.artikel_id,p.preis]));
  B={kunden:k,auftraege:a,betrieb:b.data||{},artikel:ar.map(x=>({...x,preis:px.get(x.id)??null})),lieferanten:li};bFehler='';bGeladen=true;bSpeichern();
  $('bWerk').value=geldEin(B.betrieb.satz_werkstatt);$('bMon').value=geldEin(B.betrieb.satz_montage);
 }catch(e){console.warn(e);bFehler=/PGRST20|42P01/.test(e.code||'')?'sql':navigator.onLine?'netz':''}
 if(JSON.stringify(B)!==vorher||bFehler)zeichne();
 if(KD[route.id]||route.v==='kunde'||route.v==='auftrag'||route.v==='abschluss')await ladeKunde(kundeDerSeite(),still===true);
}
const kundeDerSeite=()=>route.v==='kunde'?route.id:auftragVon(route.id)?.kunde_id;
async function ladeKunde(kid,still){
 if(!kid||!sb||!me)return;const wer=me,vorher=still&&JSON.stringify(KD[kid]);
 try{
  if(chef())await flush();
  const ids=auftraegeVon(kid).filter(a=>a.status!=='offen').map(a=>a.id);
  const[be,un,ma,mp,st,ab]=await Promise.all([
   fetchAll(()=>sb.from('belege').select('*').eq('kunde_id',kid).order('datum').order('id')),
   fetchAll(()=>sb.from('unterlagen').select('*').eq('kunde_id',kid).order('created_at',{ascending:false}).order('id')),
   fetchAll(()=>sb.from('material').select('*').eq('kunde_id',kid).order('datum').order('id')),
   chef()?fetchAll(()=>sb.from('material_preise').select('*').eq('kunde_id',kid).order('material_id')):[],
   chef()?fetchAll(()=>sb.rpc('kunde_stunden',{kid}).order('date').order('user_id')):[],
   chef()&&ids.length?sb.from('abschluesse').select('*').in('auftrag_id',ids):{data:[]}]);
  if(wer!==me)return;
  if(ab.error)throw ab.error;
  const mpx=new Map(mp.map(p=>[p.material_id,p.preis]));
  KD[kid]={belege:be,unterlagen:un,material:ma.map(m=>({...m,preis:mpx.get(m.id)??null})),stunden:st,abschluss:Object.fromEntries(ab.data.map(x=>[x.auftrag_id,x.data]))};
 }catch(e){console.warn(e);KD[kid]={belege:[],unterlagen:[],material:[],stunden:[],abschluss:{},...KD[kid],fehler:true}}
 if(kundeDerSeite()===kid&&JSON.stringify(KD[kid])!==vorher)zeichne();
}
/* ---------- Live: Änderungen der anderen von selbst nachladen ----------
   Der Server meldet nur, WELCHER Bereich sich geändert hat (Tabelle aenderungen), geladen wird mit den eigenen Rechten.
   Ohne Live-Verbindung wird alle 20 Sekunden nachgesehen, sonst zur Sicherheit jede Minute. */
let live=false,liveKanal=null,liveOffen=new Set(),liveT=null,liveTakt=0;
const STAMM=['kunden','auftraege','artikel','artikel_preise','lieferanten','betrieb'];
const beschaeftigt=()=>!$('bogen').hidden||!$('sheet').hidden||/^(SELECT|INPUT|TEXTAREA)$/.test(document.activeElement?.tagName||'');
function geaendert(bereich){liveOffen.add(bereich);clearTimeout(liveT);liveT=setTimeout(nachladen,500)}
async function nachladen(){
 if(!me||!liveOffen.size)return;
 if(document.visibilityState!=='visible'){liveOffen.clear();return} // beim Zurückkommen wird ohnehin alles geladen
 if(beschaeftigt()){clearTimeout(liveT);liveT=setTimeout(nachladen,2000);return} // niemandem beim Eintippen dazwischenfunken
 const was=liveOffen;liveOffen=new Set();
 if(was.has('profiles'))await rechtePruefen();
 if(!me)return;
 if(STAMM.some(x=>was.has(x)))await betriebLaden(true);
 else if([...was].some(x=>x!=='profiles'))await ladeKunde(kundeDerSeite(),true);
}
/** Freigabe oder Rolle geändert: App mit den neuen Rechten starten */
async function rechtePruefen(){
 try{const r=await sb.from('profiles').select('role,approved').eq('id',me).single();if(r.error)return;
  if(r.data.role!==myRole||(r.data.role==='chef'||!!r.data.approved)!==myAktiv){await flush();location.reload();return}
  if(chef())await loadChef();
 }catch(e){}
}
function liveStart(){
 if(liveKanal||DEMO)return;
 liveKanal=sb.channel('aenderungen').on('postgres_changes',{event:'*',schema:'public',table:'aenderungen'},ev=>{if(ev.new?.bereich)geaendert(ev.new.bereich)})
  .subscribe(st=>{const war=live;live=st==='SUBSCRIBED';if(live&&!war)geaendert('auftraege')});
}
function liveEnde(){if(liveKanal)sb.removeChannel(liveKanal);liveKanal=null;live=false;liveOffen.clear();clearTimeout(liveT)}
setInterval(()=>{if(me&&bGeladen&&!DEMO&&navigator.onLine&&document.visibilityState==='visible'&&(!live||++liveTakt%3===0)){liveOffen.add('auftraege');if(!live&&!myAktiv)liveOffen.add('profiles');nachladen()}},20000);
function fehlerText(e){
 const m=e?.message||'';
 return !navigator.onLine||/fetch|network|load failed/i.test(m)?'Kein Netz – bitte später nochmal versuchen'
  :e?.code==='23503'?'Geht nicht: Es hängen noch Aufträge, Rechnungen, Fotos oder Material daran'
  :e?.code==='42501'?'Dafür fehlt die Berechtigung':/^Nur /.test(m)?m:'Hat nicht geklappt: '+(m||'Fehler');
}

/* ---------- Auftrag zu einer Buchung finden ---------- */
function passt(r,auftraege){ // r = Buchung/Berichtszeile
 if(r.aid)return auftraege.find(a=>a.id===r.aid);
 const p=posNorm(r.pos);return p?auftraege.find(a=>posNorm(a.pos)===p):undefined;
}
function verknuepfe(e,alt){
 if(alt?.aid&&alt.kdnr===e.kdnr&&alt.pos===e.pos)return;
 delete e.aid;const z=ziff(e.kdnr);if(!z)return;
 const k=B.kunden.find(k=>ziff(k.nr)===z);if(!k)return;
 const as=auftraegeVon(k.id),offen=as.filter(a=>a.status==='offen');
 const a=posNorm(e.pos)?passt({pos:e.pos},as):offen.length===1?offen[0]:null;
 e.kdnr=k.nr;if(!e.kunde)e.kunde=k.name;
 if(a){e.aid=a.id;e.pos=a.pos}
}
/** Warum eine Buchung bei keinem Auftrag zählt ('' = alles gut) */
function ohneAuftrag(e){
 if(!bGeladen||!myAktiv||(e.aid&&auftragVon(e.aid)))return'';
 const z=ziff(e.kdnr),k=z&&B.kunden.find(k=>ziff(k.nr)===z);
 if(!k)return e.kdnr?`Die Nummer „${e.kdnr}“ gehört zu keinem angelegten Kunden.`:'Es ist kein angelegter Kunde ausgewählt.';
 const t={kdnr:e.kdnr,pos:e.pos};verknuepfe(t);
 return t.aid?'':posNorm(e.pos)?`Bei ${k.name} gibt es keine Position „${e.pos}“.`:`Bei ${k.name} fehlt noch die Position.`;
}
function sucheAuftraege(q){
 const w=q.toLowerCase().split(/\s+/).filter(Boolean);
 return B.auftraege.filter(a=>a.status==='offen').map(a=>({a,k:kundeVon(a.kunde_id)})).filter(({a,k})=>{
  if(!k)return false;const h=`${k.name} ${k.nr} ${ziff(k.nr)} ${k.ort} ${a.titel}`.toLowerCase();return w.every(x=>h.includes(x))});
}
function auftragWahl(liste,suche,cb){
 suche.value='';
 const z=()=>{const t=sucheAuftraege(suche.value);
  liste.innerHTML=t.slice(0,30).map(({a,k})=>`<button type="button" class="card" data-id="${esc(a.id)}"><div><div class="k">${esc(k.name)}</div><div class="m">${esc(k.nr)} · Pos. ${esc(a.pos)}${a.titel?' · '+esc(a.titel):''}</div></div></button>`).join('')
   ||`<p class="note">${B.auftraege.length?'Kein offener Auftrag gefunden.':'Noch keine Aufträge angelegt.'}</p>`};
 suche.oninput=z;liste.onclick=ev=>{const b=ev.target.closest('[data-id]');if(b)cb(b.dataset.id)};z();
}
function waehleFuerBuchung(id){
 const a=auftragVon(id),k=kundeVon(a.kunde_id);
 $('eKunde').value=k.name;$('eKdnr').value=k.nr;$('ePos').value=a.pos;$('wahlMsg').hidden=true;
 if(wizard){step=1;showStep()}else{$('wahlbox').hidden=true;toast('Auftrag gewählt – noch speichern')}
}

/* ---------- Navigation (mit Zurück-Taste des Handys) ---------- */
let route={v:'start',id:null,n:0};
const HAUPT={start:'start',kunden:'kunden',kunde:'kunden',auftrag:'kunden',abschluss:'kunden',heute:'heute',bericht:'heute',chef:'chef',setup:'setup',preise:'setup'};
const KOPF={start:'Betriebsheft',kunden:'Kunden',kunde:'Kunde',auftrag:'Auftrag',abschluss:'Abschluss',heute:'Stundenheft',bericht:'Stundenheft',chef:'Chef',setup:'Optionen',preise:'Preisliste'};
function show(v,id=null){
 const neu=v!==route.v||id!==route.id;
 if(v==='start'&&!neu)history.replaceState(route,'');
 else if(neu){route={v,id,n:route.n+1};history.pushState(route,'')}
 zeige();
 if(neu&&['kunde','auftrag','abschluss'].includes(v))ladeKunde(kundeDerSeite());
}
function zeige(){
 const v=route.v;
 document.querySelectorAll('.view').forEach(s=>s.hidden=s.id!=='v-'+v);
 document.querySelectorAll('nav.bottom button').forEach(b=>b.setAttribute('aria-current',b.dataset.v===HAUPT[v]));
 document.querySelectorAll('#reiter button').forEach(b=>b.setAttribute('aria-current',b.dataset.v===v));
 $('reiter').hidden=HAUPT[v]!=='heute';
 $('stdKopf').hidden=!['heute','bericht','chef'].includes(v);
 $('back').hidden=!['kunde','auftrag','abschluss','preise'].includes(v);
 $('kopf').textContent=KOPF[v];
 $('stdKopf').classList.toggle('nurDatum',v==='chef');
 if(v==='chef'){renderChef();loadChef()}else if(v==='heute'||v==='bericht')render();
 if(v==='setup')zeigeVersion();
 if(v==='start'&&chef()&&!$('navChef').hidden)loadChef(); // zeigt neue Anmeldungen
 zeichne();window.scrollTo(0,0);
}
/** Optionen ganz unten: welche Version läuft, und ob es eine neuere gibt */
async function zeigeVersion(){
 const el=$('version'),kopf=`<b>App-Version ${APP_VERSION}</b> vom ${APP_STAND}`;el.innerHTML=kopf;if(DEMO)return;
 try{
  const r=await fetch('sw.js?'+Date.now(),{cache:'no-store'}),neu=r.ok&&+(/betriebsheft-v(\d+)/.exec(await r.text())||[])[1];if(!neu)return;
  if(neu<=APP_VERSION){el.innerHTML=kopf+'<br>Du hast die neueste Version.';return}
  el.innerHTML=kopf+`<br>Version ${neu} ist verfügbar.<div class="btns"><button class="btn pri" id="vNeu">Jetzt aktualisieren</button></div>`;
  $('vNeu').onclick=async()=>{$('vNeu').disabled=true;$('vNeu').textContent='Lade…';
   try{await Promise.all(['./','index.html','app.css','stunden.js','betrieb.js','demo.js','start.js','config.js'].map(f=>fetch(f,{cache:'reload'})))}catch(e){toast('Kein Netz – bitte später nochmal');zeigeVersion();return}
   location.reload()};
 }catch(e){}
}
function zurueck(){
 if(route.n>0){history.back();return}
 const a=auftragVon(route.id);
 route.v==='preise'?show('setup'):route.v==='abschluss'?show('auftrag',route.id):route.v==='auftrag'&&a?show('kunde',a.kunde_id):show('kunden');
}
addEventListener('popstate',ev=>{
 if(!me)return;
 const offen=!$('bogen').hidden||!$('sheet').hidden||!$('cam').hidden;
 if(offen){stopCam();$('bogen').hidden=true;$('sheet').hidden=true;history.pushState(route,'');return}
 const s=ev.state;route=s&&KOPF[s.v]?s:{v:'start',id:null,n:0};
 if(route.v==='chef'&&!chef())route={...route,v:'start'};
 zeige();if($('back').hidden===false)ladeKunde(kundeDerSeite());
});
$('back').onclick=zurueck;
document.querySelectorAll('nav.bottom button,#reiter button').forEach(b=>b.onclick=()=>show(b.dataset.v));
function zeichne(){
 if(!me)return;
 ({start:renderStart,kunden:renderKunden,kunde:renderKunde,auftrag:renderAuftrag,abschluss:renderAbschluss,preise:renderPreise})[route.v]?.();
}
// Alle Knöpfe in den neuen Ansichten laufen über data-go / data-tu
document.addEventListener('click',ev=>{
 const g=ev.target.closest('[data-go]');if(g){const[v,id]=g.dataset.go.split('|');show(v,id||null);return}
 const t=ev.target.closest('[data-tu]');if(t&&TU[t.dataset.tu])TU[t.dataset.tu](t.dataset.id,t);
});

/* ---------- Ansichten ---------- */
function hinweis(){
 if(bFehler==='sql')return'<div class="msg err">Die Datenbank ist noch nicht eingerichtet: Bitte <b>datenbank-einrichten.sql</b> in Supabase ausführen (siehe Anleitung).</div>';
 if(bFehler==='netz')return'<div class="msg err">Kunden konnten nicht geladen werden – angezeigt wird der letzte Stand.</div>';
 if(bGeladen&&!myAktiv)return'<div class="msg err">Dein Konto ist für Kunden und Aufträge noch nicht freigeschaltet. Das macht der Chef unter <b>Chef → Team</b>.</div>';
 return'';
}
const auftragKarte=(a,mitKunde)=>{const k=kundeVon(a.kunde_id);
 return`<button class="card" data-go="auftrag|${esc(a.id)}"><div><div class="k">${esc(mitKunde?k?.name:auftragName(a))}</div><div class="m">${mitKunde?esc(k?.nr)+' · ':''}Pos. ${esc(a.pos)}${mitKunde&&a.titel?' · '+esc(a.titel):''}</div></div><div class="re">${statTag(a)}</div></button>`};
const I=d=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
/** Neu registriert und vom Chef noch nicht entschieden (settings.abgelehnt = ausgeblendet) */
const neueLeute=()=>chef()?team.filter(t=>t.role!=='chef'&&!t.approved&&!(S.settings.abgelehnt||[]).includes(t.id)):[];
function neueLeuteTeil(){
 const l=neueLeute();if(!l.length)return'';
 return`<div class="neu"><b>${l.length===1?'1 neuer Mitarbeiter wartet':l.length+' neue Mitarbeiter warten'} auf Freigabe</b>${l.map(t=>`<div class="wer"><div>${esc(t.name||'Ohne Namen')}</div><div class="note">${esc(t.email||'')}</div><div class="actions gleich"><button class="btn" data-tu="leuteNein" data-id="${esc(t.id)}">Nicht freigeben</button><button class="btn pri" data-tu="leuteJa" data-id="${esc(t.id)}">Freigeben</button></div></div>`).join('')}<p class="note">Freigegebene sehen Kunden, Aufträge und Fotos. Gib nur Leute frei, die du kennst.</p></div>`;
}
async function leuteJa(id){
 online();const r=gut(await sb.from('profiles').update({approved:true}).eq('id',id).select('id'));if(!r.length)throw eigen('Konnte nicht freigeben.');
 const t=team.find(x=>x.id===id);if(t)t.approved=true;toast((t?.name||'Mitarbeiter')+' ist freigegeben');renderTeam();renderStart();
}
function leuteAblehnen(id){S.settings.abgelehnt=[...new Set([...(S.settings.abgelehnt||[]),id])];putSettings()}
/* Vergessene Uhr und nicht gesendete Tagesberichte */
const UHR_MAX=600; // Minuten, ab denen eine laufende Zeit auffällt
function uhrMin(){const r=running();return r?Math.round((Date.now()-new Date(`${r.date}T${r.start}`))/60000):0}
function uhrTeil(){
 const r=running(),m=uhrMin();if(!r||m<UHR_MAX||isLocked(r.date))return'';
 return`<div class="neu warn"><b>Deine Uhr läuft seit ${Math.floor(m/60)} Stunden</b><p class="note">${esc(r.kunde||'Auftrag')}, gestartet ${r.date===today()?'heute':'am '+dDe(r.date)} um ${esc(r.start)} Uhr. Vergessen zu stoppen?</p><div class="actions gleich"><button class="btn pri" data-tu="uhrRichtig">Ende eintragen</button></div></div>`;
}
function offeneBerichte(){const r=running();
 return[...new Set(Object.values(S.entries).filter(e=>!e.del&&e.date<today()&&!isLocked(e.date)&&!S.days[e.date]?.sent&&e.date!==r?.date).map(e=>e.date))].sort()}
function berichtTeil(){
 const l=offeneBerichte();if(!l.length)return'';
 return`<div class="neu"><b>${l.length===1?'1 Tagesbericht ist':l.length+' Tagesberichte sind'} noch nicht gesendet</b>${l.map(d=>`<div class="wer"><div>${dLabel(d)} <span class="note">· ${fmtH(dayCalc(d).net)} Std.</span></div><div class="actions gleich"><button class="btn" data-tu="berichtZeigen" data-id="${d}">Ansehen</button><button class="btn pri" data-tu="berichtSenden" data-id="${d}">Senden</button></div></div>`).join('')}</div>`;
}
function renderStart(){
 const r=running(),offen=B.auftraege.filter(a=>a.status==='offen'&&kundeVon(a.kunde_id)),fertig=chef()?B.auftraege.filter(a=>a.status==='fertig'&&kundeVon(a.kunde_id)):[];
 const c=dayCalc(today());
 $('v-start').innerHTML=`${hinweis()}${uhrTeil()}${neueLeuteTeil()}${berichtTeil()}
 <div class="kacheln">
  <button class="kachel haupt" data-tu="stunden">${I('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>')}<b>${r?'Läuft: '+esc(r.kunde||'Auftrag'):'Stunden buchen'}</b><span>${r?'seit '+esc(r.start)+' Uhr':'heute '+fmtH(c.net)+' Std.'}</span></button>
  <button class="kachel" data-tu="belegWahl">${I('<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.500"/>')}<b>Rechnung ablegen</b><span>Foto oder PDF</span></button>
  <button class="kachel" data-tu="kundeNeu">${I('<circle cx="10" cy="8" r="4"/><path d="M3 21c0-4 3-6 7-6 1.500 0 3 .3 4 1M18 14v6M15 17h6"/>')}<b>Neuer Kunde</b><span>mit Kundennummer</span></button>
  <button class="kachel" data-go="kunden">${I('<circle cx="11" cy="11" r="7"/><path d="M21 21l-5-5"/>')}<b>Kunden</b><span>${B.kunden.length} angelegt</span></button>
 </div>
 ${Q.length?`<p class="msg" style="margin-top:14px">${Q.length} Rechnung(en) oder Foto(s) warten auf das Hochladen.</p>`:''}
 ${fertig.length?`<h2>Fertig – Rechnung schreiben (${fertig.length})</h2><div class="list">${fertig.map(a=>auftragKarte(a,true)).join('')}</div>`:''}
 <h2>Offene Aufträge${offen.length?` (${offen.length})`:''}</h2>
 <div class="list">${offen.slice(0,15).map(a=>auftragKarte(a,true)).join('')||'<div class="empty">Noch keine offenen Aufträge. Leg zuerst einen Kunden an.</div>'}</div>
 ${offen.length>15?'<button class="btn" style="margin-top:10px" data-go="kunden">Alle Kunden ansehen</button>':''}`;
}
/** Stand in der Kundenliste: offen und fertig mit Anzahl; abgerechnet nur, wenn sonst nichts mehr ansteht */
function kundeStand(as){
 const n=s=>as.filter(a=>a.status===s).length,t=(s,x)=>`<span class="badge st-${s}">${x}</span>`;
 return[n('offen')&&t('offen',n('offen')+' offen'),n('fertig')&&t('fertig',n('fertig')+' fertig')].filter(Boolean).join(' ')||(as.length?t('abgerechnet','abgerechnet'):t('leer','kein Auftrag'));
}
function renderKunden(){
 $('kHinweis').innerHTML=hinweis();
 const w=$('kSuche').value.toLowerCase().split(/\s+/).filter(Boolean);
 const l=B.kunden.filter(k=>{const h=`${k.name} ${k.nr} ${ziff(k.nr)} ${k.strasse} ${k.plz} ${k.ort} ${k.telefon} ${k.email}`.toLowerCase();return w.every(x=>h.includes(x))});
 $('kListe').innerHTML=l.slice(0,200).map(k=>{const as=auftraegeVon(k.id);
  return`<button class="card" data-go="kunde|${esc(k.id)}"><div><div class="k">${esc(k.name)}</div><div class="m">${esc(k.nr)}${k.ort?' · '+esc(k.ort):''}</div></div><div class="re">${kundeStand(as)}</div></button>`}).join('')
  ||`<div class="empty">${w.length?'Kein Kunde gefunden.':'Noch keine Kunden angelegt.'}</div>`;
}
$('kSuche').oninput=renderKunden;$('kNeu').onclick=()=>kundeBogen();

const belegeVon=(kid,aid)=>{const inQ=new Set(Q.map(q=>q.id));
 return[...(KD[kid]?.belege||[]).filter(b=>!inQ.has(b.id)),...Q.filter(q=>!q.tab).map(q=>({...q.row,wartet:true,fehler:q.fehler})).filter(b=>b.kunde_id===kid)].filter(b=>aid===undefined||(b.auftrag_id||null)===aid)};
const belegKarte=b=>`<button class="card" data-tu="belegZeigen" data-id="${esc(b.id)}"><div><div class="k">${esc(b.lieferant||'Rechnung')}</div>
 <div class="m">${dDe(b.datum)}${b.nr?' · Nr. '+esc(b.nr):''}${b.bemerkung?' · '+esc(b.bemerkung):''}</div>${b.fehler?`<div class="m rot">${esc(b.fehler)}</div>`:b.wartet?'<div class="m">wird hochgeladen, sobald Netz da ist</div>':''}</div>
 <div class="h klein">${b.betrag==null?'<span class="badge chg">Betrag fehlt</span>':eur(+b.betrag)}</div></button>`;
const belegListe=(l,kid)=>l.map(belegKarte).join('')||(KD[kid]?'<div class="empty">Noch keine Rechnung abgelegt.</div>':'<p class="note">Lade…</p>');
const ladeFehler=kid=>KD[kid]?.fehler?'<div class="msg err">Rechnungen und Stunden konnten nicht geladen werden. <button class="btn klein" data-tu="neuLaden">Nochmal</button></div>':'';
const wegLink=k=>'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent([k.strasse,`${k.plz} ${k.ort}`.trim()].filter(Boolean).join(', '));

function renderKunde(){
 const k=kundeVon(route.id),el=$('v-kunde');
 if(!k){el.innerHTML='<div class="empty">Diesen Kunden gibt es nicht (mehr).</div>';return}
 const as=auftraegeVon(k.id),ohne=belegeVon(k.id,null),adr=[k.strasse,`${k.plz} ${k.ort}`.trim()].filter(Boolean);
 const lose=chef()?stundenVon(k.id).filter(z=>!z.auftrag):[];
 el.innerHTML=`${ladeFehler(k.id)}<div class="visit"><div class="nr">Kundennr. ${esc(k.nr)}</div><div class="gross">${esc(k.name)}</div>
  ${adr.length?`<div>${adr.map(esc).join('<br>')}</div>`:''}
  ${k.telefon?`<div>${esc(k.telefon)}</div>`:''}${k.email?`<div>${esc(k.email)}</div>`:''}
  ${k.bemerkung?`<div class="bem">${esc(k.bemerkung)}</div>`:''}
  <div class="btns">${k.telefon?`<a class="btn" href="tel:${esc(k.telefon.replace(/[^\d+]/g,''))}">Anrufen</a>`:''}${k.email?`<a class="btn" href="mailto:${encodeURIComponent(k.email).replace(/%40/g,'@')}">E-Mail</a>`:''}${adr.length?`<a class="btn" target="_blank" rel="noopener" href="${esc(wegLink(k))}">Karte</a>`:''}<button class="btn" data-tu="kundeBearb" data-id="${esc(k.id)}">Bearbeiten</button></div></div>
 <h2>Aufträge</h2><div class="list">${as.map(a=>auftragKarte(a)).join('')||'<div class="empty">Noch kein Auftrag bei diesem Kunden.</div>'}</div>
 <div class="btns"><button class="btn pri" data-tu="auftragNeu" data-id="${esc(k.id)}">+ Neue Position / Auftrag</button></div>
 ${lose.length?`<h2>Stunden ohne passende Position</h2><p class="note" style="margin:-4px 0 10px">Diese Buchungen laufen auf die Kundennummer, passen aber zu keinem Auftrag.</p><div class="list">${lose.map(z=>`<div class="card"><div><div class="k">${esc(z.wer)} · ${z.min==null?'läuft gerade':fmtH(z.min)+' Std.'}</div><div class="m">${dDe(z.date)} · ${esc(z.art)} · Pos. ${esc(z.pos||'–')}</div></div>
  ${z.gesendet&&z.id?`<select data-zuordnen="${esc(z.uid)}|${esc(z.date)}|${esc(z.id)}" aria-label="Auftrag zuordnen"><option value="">Zuordnen…</option>${as.map(a=>`<option value="${esc(a.id)}">Pos. ${esc(a.pos)} ${esc(a.titel)}</option>`).join('')}</select>`:'<span class="badge">Tag noch nicht gesendet</span>'}</div>`).join('')}</div>`:''}
 <h2>Rechnungen ohne Auftrag</h2><div class="list">${belegListe(ohne,k.id)}</div>
 <div class="btns"><button class="btn" data-tu="belegKunde" data-id="${esc(k.id)}">Rechnung ablegen</button></div>
 <p class="note">Rechnungen zu einem Auftrag findest du beim jeweiligen Auftrag.</p>`;
}
$('v-kunde').addEventListener('change',async ev=>{
 const s=ev.target.closest('[data-zuordnen]');if(!s||!s.value)return;const[uid_,date,id]=s.dataset.zuordnen.split('|');s.disabled=true;
 try{await patchDay(uid_,date,d=>({...d,rows:(d.rows||[]).map(r=>r.id===id?{...r,aid:s.value}:r)}));toast('Zugeordnet')}catch(e){toast(fehlerText(e))}
 ladeKunde(route.id);
});

/* Alle Stunden auf einen Kunden: direkt aus der Buchung, sonst (Buchung nicht mehr da) aus dem Tagesbericht */
function stundenVon(kid){
 const as=auftraegeVon(kid);
 return(KD[kid]?.stunden||[]).map(x=>{const r=x.r;
  const z={uid:x.user_id,wer:x.name,date:x.date,gesendet:x.gesendet,id:r.id,art:r.art||'',pos:r.pos||'',taet:r.taet||'',min:!r.live?(r.min!=null?+r.min:(+r.std||0)*60):null,auftrag:passt(r,as)};
  if(r.live){
   const ich=x.user_id===me&&S.entries[r.id],e=ich&&!ich.del?ich:r,s={...DEF_SETTINGS};
   for(const k in r.eins||{})if(r.eins[k]!=null&&r.eins[k]!=='')s[k]=r.eins[k];
   const pausen=e===ich?dayObj(x.date).pauses:r.pausen||[{start:s.bf,min:+s.bfMin||15,on:true},{start:s.mi,min:+s.miMin||30,on:true}];
   z.taet=taskStr(e);z.laeuft=!!(e.start&&!e.end&&e.hours==null);z.seit=e.start;if(!z.laeuft)z.min=entryMin(e,pausen,null);
  }
  return z});
}
const meineMin=a=>{const nr=ziff(kundeVon(a.kunde_id)?.nr),as=auftraegeVon(a.kunde_id);let m={Montage:0,Werkstatt:0};
 for(const d of new Set(Object.values(S.entries).filter(e=>!e.del&&(e.aid===a.id||ziff(e.kdnr)===nr)).map(e=>e.date)))
  for(const{e,min}of dayCalc(d).rows)if((e.aid===a.id||(!e.aid&&ziff(e.kdnr)===nr))&&passt(e,as)?.id===a.id)m[e.art]=(m[e.art]||0)+min;
 return m};

function auswertung(a){
 const kd=KD[a.kunde_id],ab=kd?.abschluss?.[a.id],alle=stundenVon(a.kunde_id);
 const z=alle.filter(x=>x.auftrag?.id===a.id),zeilen=z.filter(x=>x.min!=null);
 const sum=art=>zeilen.filter(x=>x.art===art).reduce((s,x)=>s+x.min,0);
 const werk=sum('Werkstatt'),mon=sum('Montage');
 const satz=a.status!=='offen'&&ab?.saetze||{werk:B.betrieb.satz_werkstatt,mon:B.betrieb.satz_montage};
 const geldFuer=(min,s)=>s==null?null:cent(min/60*s);
 const eWerk=geldFuer(werk,satz.werk),eMon=geldFuer(mon,satz.mon);
 const belege=belegeVon(a.kunde_id,a.id),sBeleg=cent(belege.reduce((s,b)=>s+(+b.betrag||0),0));
 const mat=materialVon(a),sMat=cent(mat.reduce((s,m)=>s+(mSumme(m)||0),0)),material=cent(sBeleg+sMat);
 const vollst=(eWerk!=null||!werk)&&(eMon!=null||!mon);
 const fehlt=[];
 const laeuft=z.filter(x=>x.laeuft);
 if(laeuft.length)fehlt.push(`Zeit läuft noch und zählt erst nach dem Beenden: ${laeuft.map(x=>`${x.wer} (${dDe(x.date).slice(0,6)} seit ${x.seit})`).join(', ')}`);
 const oB=belege.filter(b=>b.betrag==null).length;if(oB)fehlt.push(`${oB} Rechnung(en) ohne Betrag`);
 const oP=mat.filter(m=>m.preis==null).length;if(oP)fehlt.push(`${oP} Material-Eintrag/Einträge ohne Preis – im Auftrag antippen und Preis eintragen`);
 if(belege.some(b=>b.wartet))fehlt.push('Mindestens eine Rechnung ist noch nicht hochgeladen.');
 const lose=alle.filter(x=>!x.auftrag).length;if(lose)fehlt.push(`${lose} Buchung(en) auf diesen Kunden ohne passende Position – beim Kunden zuordnen`);
 const oA=belegeVon(a.kunde_id,null).length;if(oA)fehlt.push(`${oA} Rechnung(en) liegen beim Kunden ohne Auftrag`);
 if(a.status!=='offen'&&ab&&(Math.round(ab.werk)!==Math.round(werk)||Math.round(ab.mon)!==Math.round(mon)||cent(ab.material)!==material))
  fehlt.push(`Seit dem Beenden hat sich etwas geändert (damals: Werkstatt ${fmtH(ab.werk)} Std., Montage ${fmtH(ab.mon)} Std., Material ${eur(ab.material)})`);
 const tage=zeilen.map(x=>x.date).sort();
 return{laeuft,zeilen:zeilen.sort((x,y)=>x.date.localeCompare(y.date)||x.wer.localeCompare(y.wer)),werk,mon,satz,eWerk,eMon,belege,sBeleg,mat,sMat,material,fehlt,vollst,arbeit:cent((eWerk||0)+(eMon||0)),
  gesamt:cent((eWerk||0)+(eMon||0)+material),von:tage[0],bis:tage[tage.length-1]};
}
/** Nur für Chefs: wer wann wie lange – neueste zuerst, ältere eingeklappt */
function werHatGearbeitet(x){
 const m=new Map();
 for(const z of x.zeilen){const k=[z.uid,z.date,z.art].join('|'),g=m.get(k);g?g.min+=z.min:m.set(k,{...z})}
 const karte=(z,re)=>`<div class="wzeile"><div><b>${esc(z.wer)}</b><span>${dDe(z.date)} · ${esc(z.art)}</span></div><div class="h">${re}</div></div>`;
 const l=[...x.laeuft.map(z=>karte(z,`läuft seit ${esc(z.seit)}`)),...[...m.values()].sort((a,b)=>b.date.localeCompare(a.date)||a.wer.localeCompare(b.wer)).map(z=>karte(z,fmtH(z.min)+' Std.'))];
 return l.length?`<div class="wer-liste">${l.slice(0,5).join('')}${l.length>5?`<details><summary>${l.length-5} weitere anzeigen</summary>${l.slice(5).join('')}</details>`:''}</div>`:'';
}
function renderAuftrag(){
 const a=auftragVon(route.id),k=a&&kundeVon(a.kunde_id),el=$('v-auftrag');
 if(!k){el.innerHTML='<div class="empty">Diesen Auftrag gibt es nicht (mehr).</div>';return}
 const offen=a.status==='offen',x=chef()&&KD[k.id]?auswertung(a):null,m=x?{Werkstatt:x.werk,Montage:x.mon}:meineMin(a);
 el.innerHTML=`${ladeFehler(k.id)}<div class="visit"><button class="nr link" data-go="kunde|${esc(k.id)}">${esc(k.name)} ›</button><div class="gross">${esc(auftragName(a))}</div>
  <div>${esc(k.nr)} · Pos. ${esc(a.pos)} ${statTag(a)}${a.fertig_am?` seit ${dDe(a.fertig_am)}`:''}</div>${a.beschreibung?`<div class="bem">${esc(a.beschreibung)}</div>`:''}
  <div class="btns"><button class="btn" data-tu="auftragBearb" data-id="${esc(a.id)}">Bearbeiten</button></div></div>
 ${offen?`<div class="actions gleich"><button class="big scan" data-tu="buchen" data-id="${esc(a.id)}">Stunden buchen</button><button class="big hand" data-tu="belegAuftrag" data-id="${esc(a.id)}">Rechnung ablegen</button></div><button class="big hand breit" data-tu="matNeu" data-id="${esc(a.id)}">Material eintragen</button>`:''}
 ${unterlagenTeil(a)}
 <h2>${chef()?'Stunden':'Meine Stunden'}</h2><div class="konto"><div><b>${chef()&&!x?'…':fmtH(m.Werkstatt)}</b><span>Std. Werkstatt${zeit(m.Werkstatt)}</span></div><div><b>${chef()&&!x?'…':fmtH(m.Montage)}</b><span>Std. Montage${zeit(m.Montage)}</span></div></div>${x?werHatGearbeitet(x):''}
 <h2>${chef()?'Material':'Mein Material'}</h2><div class="list">${materialVon(a).map(matKarte).join('')||(KD[k.id]?'<div class="empty">Noch kein Material eingetragen.</div>':'<p class="note">Lade…</p>')}</div>
 <h2>${chef()?'Rechnungen':'Meine Rechnungen'}</h2><div class="list">${belegListe(belegeVon(k.id,a.id),k.id)}</div>
 ${chef()&&!offen?`<div class="btns"><button class="btn" data-tu="belegAuftrag" data-id="${esc(a.id)}">Rechnung nachreichen</button></div>`:''}
 ${chef()?`<button class="gross-btn" data-go="abschluss|${esc(a.id)}">${offen?'Kosten ansehen und beenden …':'Abschluss ansehen'}</button>`:''}`;
}
function renderAbschluss(){
 const a=auftragVon(route.id),k=a&&kundeVon(a.kunde_id),el=$('v-abschluss');
 if(!k||!chef()){el.innerHTML='<div class="empty">Nicht verfügbar.</div>';return}
 const kd=KD[k.id];if(!kd){el.innerHTML='<p class="note">Lade…</p>';return}
 const x=auswertung(a),offen=a.status==='offen';
 const zeile=(t,min,s,e)=>`<tr><td class="fest">${t}</td><td class="n">${fmtH(min)}</td><td class="n">${s==null?'–':eur(+s)}</td><td class="n">${e==null?'–':eur(e)}</td></tr>`;
 el.innerHTML=`${ladeFehler(k.id)}
 ${offen?`<div class="neu nodruck"><b>Dieser Auftrag ist noch offen</b><p class="note">Hier siehst du erst mal nur die Kosten. Beendet ist er, wenn du auf den Knopf tippst.</p><button class="gross-btn" data-tu="beenden" data-id="${esc(a.id)}" ${kd.fehler?'disabled':''}>Jetzt beenden – auf „fertig“ setzen</button></div>`:''}
 ${x.fehlt.length?`<div class="msg err nodruck"><b>Bitte prüfen</b><ul>${x.fehlt.map(f=>`<li>${esc(f)}</li>`).join('')}</ul></div>`:''}
 <div class="blatt"><div class="blattkopf"><div><div class="gross">${esc(k.name)}</div>${[k.strasse,`${k.plz} ${k.ort}`.trim(),k.telefon,k.email].filter(Boolean).map(esc).join('<br>')}</div>
  <div class="re">Kundennr. <b>${esc(k.nr)}</b><br>Position <b>${esc(a.pos)}</b><br>${offen?'<b>Noch offen</b>':'Beendet '+dDe(a.fertig_am)}</div></div>
  <p><b>${esc(auftragName(a))}</b>${a.beschreibung?'<br>'+esc(a.beschreibung).replace(/\n/g,'<br>'):''}${x.von?`<br>${offen?'Bisher gearbeitet':'Ausgeführt'} ${x.von===x.bis?'am '+dDe(x.von):dDe(x.von)+' – '+dDe(x.bis)}`:''}</p>
  <h3>Arbeitszeit</h3><table><thead><tr><th>Art</th><th class="n">Stunden</th><th class="n">€/Std.</th><th class="n">Betrag</th></tr></thead><tbody>
   ${zeile('Werkstatt',x.werk,x.satz.werk,x.eWerk)}${zeile('Montage',x.mon,x.satz.mon,x.eMon)}</tbody>
   <tfoot><tr><td class="fest">Zusammen</td><td class="n">${fmtH(x.werk+x.mon)}</td><td></td><td class="n">${x.vollst?eur(x.arbeit):'–'}</td></tr></tfoot></table>
  ${x.vollst?'':'<p class="note nodruck">Kein Stundensatz hinterlegt – unter <b>Optionen</b> eintragen, dann werden die Stunden in Euro gerechnet.</p>'}
  ${x.mat.length?`<h3>Material aus der Preisliste</h3><table><thead><tr><th>Material</th><th class="n">Menge</th><th class="n">Preis</th><th class="n">Netto</th></tr></thead><tbody>${matGruppen(x.mat).map(m=>`<tr><td>${esc(m.name)}</td><td class="n">${mZahl(m.menge)} ${esc(m.einheit)}</td><td class="n">${m.preis==null?'fehlt':eur(+m.preis)}</td><td class="n">${m.preis==null?'–':eur(m.summe)}</td></tr>`).join('')}</tbody><tfoot><tr><td colspan="3">Zusammen</td><td class="n">${eur(x.sMat)}</td></tr></tfoot></table>`:''}
  <h3>Rechnungen von Lieferanten</h3>${x.belege.length?`<table><thead><tr><th>Datum</th><th>Lieferant</th><th class="n">Netto</th></tr></thead><tbody>
   ${x.belege.map(b=>`<tr><td class="fest">${dDe(b.datum)}</td><td>${esc(b.lieferant||'Rechnung')}${b.nr?`<div class="m">Nr. ${esc(b.nr)}</div>`:''}${b.bemerkung?`<div class="m">${esc(b.bemerkung)}</div>`:''}</td><td class="n">${b.betrag==null?'fehlt':eur(+b.betrag)}</td></tr>`).join('')}</tbody>
   <tfoot><tr><td colspan="2">Zusammen</td><td class="n">${eur(x.sBeleg)}</td></tr></tfoot></table>`:'<p class="note">Keine Rechnungen abgelegt.</p>'}
  <div class="summe"><span>${x.vollst?'Gesamt netto':'Material netto (ohne Arbeitszeit)'}</span><b>${eur(x.vollst?x.gesamt:x.material)}</b></div>
  <h3>Stundennachweis</h3>${x.zeilen.length?`<table><thead><tr><th>Datum</th><th>Wer / was</th><th>Art</th><th class="n">Std.</th></tr></thead><tbody>${x.zeilen.map(z=>`<tr><td class="fest">${dDe(z.date)}</td><td>${esc(z.wer)}${z.taet?`<div class="m">${esc(z.taet)}</div>`:''}</td><td class="fest">${esc(z.art)}</td><td class="n">${fmtH(z.min)}</td></tr>`).join('')}</tbody></table>`:'<p class="note">Noch keine Stunden gebucht.</p>'}
 </div>
 <div class="btns nodruck"><button class="btn" data-tu="drucken">Drucken / als PDF</button><button class="btn" data-tu="abKopieren" data-id="${esc(a.id)}">Als Text kopieren</button></div>
 <div class="nodruck">${offen?`<button class="gross-btn" data-tu="beenden" data-id="${esc(a.id)}" ${kd.fehler?'disabled':''}>Auftrag jetzt beenden</button><p class="note">Danach kann niemand mehr aus der Auftragsliste darauf buchen. Du kannst ihn jederzeit wieder öffnen.</p>`
  :`${a.status==='fertig'?`<button class="gross-btn" data-tu="abgerechnet" data-id="${esc(a.id)}">Rechnung geschrieben ✓</button><p class="note">Antippen, wenn deine Rechnung an den Kunden raus ist. Der Auftrag verschwindet dann von der Startseite und bleibt beim Kunden als „abgerechnet“ gespeichert.</p>`:''}<div class="btns"><button class="btn" data-tu="oeffnen" data-id="${esc(a.id)}">Auftrag wieder öffnen</button></div>`}</div>`;
}
function abschlussText(a){
 const k=kundeVon(a.kunde_id),x=auswertung(a),z=(t,min,s,e)=>`${t}: ${fmtH(min)} Std.${s==null?'':` × ${eur(+s)} = ${eur(e)}`}`;
 return[`${k.name}`,k.strasse,`${k.plz} ${k.ort}`.trim(),`Kundennr. ${k.nr}, Position ${a.pos}`,auftragName(a),'',
  'ARBEITSZEIT',z('Werkstattarbeit',x.werk,x.satz.werk,x.eWerk),z('Montagearbeit',x.mon,x.satz.mon,x.eMon),'',
  ...(x.mat.length?['MATERIAL AUS DER PREISLISTE (netto)',...matGruppen(x.mat).map(m=>`${m.name}: ${mZahl(m.menge)} ${m.einheit}${m.preis==null?', Preis fehlt':` × ${eur(+m.preis)} = ${eur(m.summe)}`}`),'']:[]),
  'RECHNUNGEN VON LIEFERANTEN (netto)',...(x.belege.length?x.belege.map(b=>`${dDe(b.datum)} ${b.lieferant||'Rechnung'}${b.nr?' Nr. '+b.nr:''}: ${b.betrag==null?'Betrag fehlt':eur(+b.betrag)}`):['keine']),`Material zusammen: ${eur(x.material)}`,'',
  ...(x.vollst?[`GESAMT NETTO: ${eur(x.gesamt)}`]:[])].filter((l,i)=>l||i>4).join('\n');
}

/* ---------- Bögen (Formulare) ---------- */
const feld=(id,label,wert,attr='')=>`<div class="f"><label for="${id}">${label}</label><input id="${id}" value="${esc(wert??'')}" autocomplete="off" ${attr}></div>`;
function bogen(titel,html){$('bogenT').textContent=titel;$('bogenI').innerHTML=html;$('bogen').hidden=false;$('bogen').querySelector('.box').scrollTop=0}
const bogenZu=()=>{$('bogen').hidden=true;$('bogenI').innerHTML=''};
const bogenMsg=t=>{const m=$('bogenM');m.hidden=!t;m.textContent=t||'';if(t)m.scrollIntoView({block:'nearest'})};
const knoepfe=(loeschen)=>`<div class="msg err" id="bogenM" hidden></div><div class="sheetbtns"><button class="btn" data-tu="zu">Abbrechen</button><button class="btn pri" id="bogenOk">Speichern</button></div>${loeschen?`<div class="sheetbtns"><button class="btn" id="bogenDel">${loeschen}</button></div>`:''}`;
/** Speichern-Knopf: gegen Doppeltippen gesperrt, Fehler werden im Bogen angezeigt */
function beiOk(fn,id='bogenOk'){const b=$(id);if(b)b.onclick=async()=>{b.disabled=true;bogenMsg('');try{await fn()}catch(e){console.warn(e);bogenMsg(e.eigen||fehlerText(e))}finally{b.disabled=false}}}
const eigen=t=>Object.assign(new Error(t),{eigen:t});
function zweimal(id,fn){const b=$(id);if(!b)return;const t=b.textContent;let scharf=false;beiOk(async()=>{if(!scharf){scharf=true;b.textContent='Nochmal tippen: wirklich löschen';setTimeout(()=>{scharf=false;b.textContent=t},4000);return}await fn()},id)}
const gut=r=>{if(r.error)throw r.error;return r.data};
const online=()=>{if(!navigator.onLine)throw eigen('Dafür brauchst du Netz.')};
function setze(liste,z){const i=B[liste].findIndex(x=>x.id===z.id);if(i<0)B[liste].unshift(z);else B[liste][i]=z;bSpeichern()}
/** Anlegen mit fester ID: Wird nach einem Netzabbruch nochmal gespeichert, entsteht kein zweiter Datensatz */
async function anlegen(tab,z){
 const r=await sb.from(tab).insert(z).select().single();
 if(r.error?.code==='23505'){const da=await sb.from(tab).select('*').eq('id',z.id).maybeSingle();if(da.data)return da.data;throw eigen('Diese Position gibt es bei dem Kunden schon.')}
 return gut(r);
}
const naechstePos=kid=>String(Math.max(0,...auftraegeVon(kid).map(a=>parseInt(posNorm(a.pos))||0))+1);

function kundeBogen(k){
 const id=k?.id||neueId(),aid=neueId();
 bogen(k?'Kunde bearbeiten':'Neuer Kunde',`${k?`<p class="note" style="margin:-6px 0 12px">Kundennr. ${esc(k.nr)}</p>`:'<p class="note" style="margin:-6px 0 12px">Die Kundennummer wird beim Speichern automatisch vergeben.</p>'}
 ${feld('kName','Name / Firma',k?.name)}${feld('kStr','Straße und Hausnummer',k?.strasse)}
 <div class="two schmal">${feld('kPlz','PLZ',k?.plz,'inputmode="numeric"')}${feld('kOrt','Ort',k?.ort)}</div>
 ${feld('kTel','Telefon',k?.telefon,'type="tel"')}${feld('kMail','E-Mail',k?.email,'type="email" inputmode="email"')}
 <div class="f"><label for="kBem">Bemerkung</label><textarea id="kBem">${esc(k?.bemerkung)}</textarea></div>
 ${k?'':`<h2 style="margin-top:6px">Erster Auftrag</h2><div class="two schmal">${feld('kPos','Position','1')}${feld('kTitel','Was wird gemacht?','','placeholder="z. B. Einbauküche"')}</div>`}
 ${knoepfe(k&&chef()?'Kunde löschen':'')}`);
 beiOk(async()=>{
  const w=x=>$(x).value.trim(),z={name:w('kName'),strasse:w('kStr'),plz:w('kPlz'),ort:w('kOrt'),telefon:w('kTel'),email:w('kMail'),bemerkung:w('kBem')};
  if(!z.name)throw eigen('Bitte einen Namen eintragen.');online();
  if(k){setze('kunden',gut(await sb.from('kunden').update(z).eq('id',id).select().single()));bogenZu();toast('Gespeichert');zeichne();return}
  const pos=w('kPos'),titel=w('kTitel');
  let neu=await anlegen('kunden',{id,...z});setze('kunden',neu);
  if(pos||titel)setze('auftraege',await anlegen('auftraege',{id:aid,kunde_id:id,pos:pos||'1',titel}));
  bogenZu();toast('Angelegt: Kundennr. '+neu.nr);show('kunde',id);
  if(auftragVon(aid))show('auftrag',aid); // gleich im Auftrag weiter: Kamera, Material, Stunden
 });
 zweimal('bogenDel',async()=>{online();gut(await sb.from('kunden').delete().eq('id',id));B.kunden=B.kunden.filter(x=>x.id!==id);bSpeichern();bogenZu();toast('Kunde gelöscht');show('kunden')});
}
function auftragBogen(kid,a){
 const id=a?.id||neueId();
 bogen(a?'Auftrag bearbeiten':'Neuer Auftrag',`<p class="note" style="margin:-6px 0 12px">${esc(kundeVon(kid).name)} · ${esc(kundeVon(kid).nr)}</p>
 <div class="two schmal">${feld('aPos','Position',a?.pos??naechstePos(kid))}${feld('aTitel','Was wird gemacht?',a?.titel,'placeholder="z. B. Einbauküche"')}</div>
 <div class="f"><label for="aBesch">Beschreibung</label><textarea id="aBesch">${esc(a?.beschreibung)}</textarea></div>${knoepfe(a&&chef()?'Auftrag löschen':'')}`);
 beiOk(async()=>{
  const z={pos:$('aPos').value.trim(),titel:$('aTitel').value.trim(),beschreibung:$('aBesch').value.trim()};
  if(!z.pos)throw eigen('Bitte eine Position eintragen.');
  if(auftraegeVon(kid).some(x=>x.id!==id&&posNorm(x.pos)===posNorm(z.pos)))throw eigen('Diese Position gibt es bei dem Kunden schon.');
  online();
  setze('auftraege',a?gut(await sb.from('auftraege').update(z).eq('id',id).select().single()):await anlegen('auftraege',{id,kunde_id:kid,...z}));
  bogenZu();toast('Gespeichert');a?zeichne():show('auftrag',id);
 });
 zweimal('bogenDel',async()=>{online();
  if(auswertungLeer(a))gut(await sb.from('auftraege').delete().eq('id',id));else throw eigen('Auf diesen Auftrag sind schon Stunden, Material, Rechnungen oder Fotos abgelegt.');
  B.auftraege=B.auftraege.filter(x=>x.id!==id);bSpeichern();bogenZu();toast('Auftrag gelöscht');show('kunde',kid)});
}
const auswertungLeer=a=>{const kd=KD[a.kunde_id];if(!kd||kd.fehler)throw eigen('Erst laden lassen, dann nochmal versuchen.');
 return!stundenVon(a.kunde_id).some(z=>z.auftrag?.id===a.id)&&!belegeVon(a.kunde_id,a.id).length&&!materialVon(a).length&&!unterlagenVon(a.kunde_id,a.id).length};

/* ---------- Rechnungen: Warteschlange (funktioniert auch ohne Netz) ---------- */
let Q=[],qLaeuft=false; // {id,uid,tab ('unterlagen', sonst Rechnung),row,seiten:[{pfad,typ,blob,hoch}],fehler}
const idb=()=>new Promise((ok,nein)=>{const r=indexedDB.open('betriebsheft',1);r.onupgradeneeded=()=>r.result.createObjectStore('belege',{keyPath:'id'});r.onsuccess=()=>ok(r.result);r.onerror=()=>nein(r.error)});
async function idbTu(modus,fn){const d=await idb();try{return await new Promise((ok,nein)=>{const t=d.transaction('belege',modus),r=fn(t.objectStore('belege'));t.oncomplete=()=>ok(r.result);t.onerror=t.onabort=()=>nein(t.error)})}finally{d.close()}}
async function qLaden(){const wer=me;try{const l=await idbTu('readonly',s=>s.getAll());if(wer===me)Q=l.filter(q=>q.uid===me)}catch(e){console.warn(e)}}
async function qPut(q){try{await idbTu('readwrite',s=>s.put(q));return true}catch(e){console.warn(e);return false}}
async function qDel(id){Q=Q.filter(q=>q.id!==id);try{await idbTu('readwrite',s=>s.delete(id))}catch(e){console.warn(e)}}
async function belegeSenden(){
 if(!sb||!me||qLaeuft||!navigator.onLine||!Q.length)return;
 qLaeuft=true;const wer=me;let geaendert=false;
 try{
  for(const q of[...Q]){
   if(q.fehler||wer!==me)continue;
   let e=null;
   for(const s of q.seiten){
    if(s.hoch)continue;
    const r=await sb.storage.from('belege').upload(s.pfad,s.blob,{contentType:s.typ});
    if(r.error&&!/exists|duplicate/i.test(r.error.message||'')){e=r.error;break}
    s.hoch=true;
   }
   if(!e){const r=await sb.from(q.tab||'belege').insert(q.row);if(r.error&&r.error.code!=='23505')e=r.error}
   if(!e){await qDel(q.id);geaendert=true;const l=KD[q.row.kunde_id]?.[q.tab||'belege'];if(l&&!l.some(b=>b.id===q.id))q.tab?l.unshift(q.row):l.push(q.row);continue}
   console.warn(e);
   const st=+(e.statusCode||e.status||0);
   if(/^(42501|23\d{3}|22\d{3})$/.test(e.code||'')||[400,403,413,415].includes(st)){ // endgültig abgelehnt
    q.fehler=e.code==='42501'||st===403?'Abgelehnt: Auftrag ist beendet oder Konto nicht freigeschaltet':'Hochladen abgelehnt: '+(e.message||'Fehler');await qPut(q);geaendert=true;
   }else break; // Netz/Server: später nochmal
  }
 }catch(e){console.warn(e)}
 qLaeuft=false;if(geaendert)zeichne();
}
addEventListener('online',()=>{belegeSenden();if(me)betriebLaden()});setInterval(belegeSenden,30000);

async function alsSeite(f){
 if(f.type==='application/pdf'||/\.pdf$/i.test(f.name)){
  if(f.size>15e6)throw eigen('Die PDF ist zu groß (höchstens 15 MB).');
  return{typ:'application/pdf',blob:new Blob([await f.arrayBuffer()],{type:'application/pdf'})}}
 let bmp;try{bmp=await createImageBitmap(f)}catch(e){throw eigen('Diese Datei kann ich nicht lesen – bitte ein Foto oder eine PDF nehmen.')}
 const m=Math.min(1,2000/Math.max(bmp.width,bmp.height)),cv=document.createElement('canvas');cv.width=Math.round(bmp.width*m);cv.height=Math.round(bmp.height*m);
 cv.getContext('2d').drawImage(bmp,0,0,cv.width,cv.height);bmp.close?.();
 const blob=await new Promise(ok=>cv.toBlob(ok,'image/jpeg',.82));if(!blob)throw eigen('Das Foto konnte nicht verarbeitet werden.');
 // kleines Vorschaubild, damit die Übersicht ohne Nachladen der großen Fotos auskommt
 const k=document.createElement('canvas'),q=Math.min(cv.width,cv.height);k.width=k.height=240;k.getContext('2d').drawImage(cv,(cv.width-q)/2,(cv.height-q)/2,q,q,0,0,240,240);
 return{typ:'image/jpeg',blob,mini:k.toDataURL('image/jpeg',.6)};
}
const auftragOptionen=(kid,sel,nurAuftrag)=>(nurAuftrag?'':`<option value="">Nur beim Kunden (ohne Auftrag)</option>`)+auftraegeVon(kid).filter(a=>a.status==='offen'||a.id===sel||chef()).map(a=>`<option value="${esc(a.id)}" ${a.id===sel?'selected':''}>Pos. ${esc(a.pos)} ${esc(a.titel)}</option>`).join('');
const belegFelder=(kid,b)=>`<div class="f"><label for="rAuf">Gehört zu</label><select id="rAuf">${auftragOptionen(kid,b.auftrag_id)}</select></div>
 <div class="f"><label for="rLief">Lieferant</label><div class="chips klein" style="margin:0 0 4px">${B.lieferanten.map(l=>`<button type="button" data-tu="liefWahl" data-id="${esc(l.name)}" aria-pressed="${l.name===b.lieferant}">${esc(l.name)}</button>`).join('')}</div><input id="rLief" value="${esc(b.lieferant??'')}" autocomplete="off" placeholder="oder anderen eintippen"></div>
 <div class="two">${feld('rBetrag','Betrag netto (€)',geldEin(b.betrag),'inputmode="decimal" placeholder="z. B. 249,90"')}${feld('rDatum','Rechnungsdatum',b.datum,'type="date"')}</div>
 ${feld('rNr','Rechnungsnummer (optional)',b.nr)}${feld('rBem','Bemerkung (optional)',b.bemerkung)}`;
function belegWerte(){
 const betrag=geld($('rBetrag').value);if(Number.isNaN(betrag))throw eigen('Den Betrag kann ich nicht lesen – z. B. 249,90 eintragen.');
 if(betrag!=null&&Math.abs(betrag)>=1e10)throw eigen('Der Betrag ist zu groß.');
 if(!$('rDatum').value)throw eigen('Bitte ein Datum eintragen.');
 return{auftrag_id:$('rAuf').value||null,lieferant:$('rLief').value.trim(),betrag,datum:$('rDatum').value,nr:$('rNr').value.trim(),bemerkung:$('rBem').value.trim()};
}
const SEITENWAHL=`<div class="two" style="margin-bottom:12px"><label class="scanbtn">Foto machen<input type="file" id="rFoto" accept="image/*" capture="environment"></label><label class="scanbtn hell">PDF / Datei<input type="file" id="rDatei" accept="application/pdf,image/*" multiple></label></div>
 <div class="seiten" id="rSeiten"></div>`;
/** Verbindet SEITENWAHL mit der Liste seiten; Rückgabe: weitere Dateien aufnehmen */
function seitenWahl(seiten){
 let urls=[];
 const zeig=()=>{urls.forEach(u=>URL.revokeObjectURL(u));urls=[];$('rSeiten').innerHTML=seiten.map((s,i)=>{let v='<span>PDF</span>';if(s.typ!=='application/pdf'){const u=URL.createObjectURL(s.blob);urls.push(u);v=`<img src="${u}" alt="Seite ${i+1}">`}
  return`<div>${v}<button type="button" data-weg="${i}" aria-label="Seite ${i+1} entfernen">×</button></div>`}).join('')};
 $('rSeiten').onclick=ev=>{const b=ev.target.closest('[data-weg]');if(b){seiten.splice(+b.dataset.weg,1);zeig()}};
 const dazu=async fs=>{$('bogenOk').disabled=true;bogenMsg('');const el=$('rSeiten');
  try{for(const f of fs)seiten.push(await alsSeite(f))}catch(e){if(el.isConnected)bogenMsg(e.eigen||'Datei konnte nicht gelesen werden.')}
  if(el.isConnected){zeig();$('bogenOk').disabled=false}};
 for(const x of['rFoto','rDatei'])$(x).onchange=ev=>{const fs=[...ev.target.files];ev.target.value='';dazu(fs)};
 return dazu;
}
const mitPfad=(id,seiten)=>seiten.map((x,i)=>({...x,pfad:`${me}/${id}-${i+1}.${x.typ==='application/pdf'?'pdf':'jpg'}`}));
async function inSchlange(q){
 const fest=await qPut(q);if(!fest&&!navigator.onLine)throw eigen('Auf dem Handy ist kein Platz zum Zwischenspeichern. Bitte mit Netz nochmal versuchen.');
 Q.push(q);
}
function belegBogen(kid,aid){
 const id=neueId(),k=kundeVon(kid),seiten=[];
 bogen('Rechnung ablegen',`<p class="note" style="margin:-6px 0 12px">${esc(k.name)} · ${esc(k.nr)}</p>
 ${SEITENWAHL}${belegFelder(kid,{auftrag_id:aid,datum:today()})}
 <p class="note" style="margin:-4px 0 12px">Betrag gerade nicht zur Hand? Einfach leer lassen und später nachtragen.</p>${knoepfe()}`);
 seitenWahl(seiten);
 beiOk(async()=>{
  if(!seiten.length)throw eigen('Bitte erst ein Foto machen oder eine PDF wählen.');
  const w=belegWerte();
  const s=mitPfad(id,seiten);
  const q={id,uid:me,seiten:s,row:{id,kunde_id:kid,...w,created_by:me,dateien:s.map(({pfad,typ})=>({pfad,typ}))}};
  await inSchlange(q);bogenZu();toast(navigator.onLine?'Rechnung abgelegt':'Gespeichert – wird mit Netz hochgeladen');
  const da=(route.v==='auftrag'&&route.id===w.auftrag_id)||(route.v==='kunde'&&!w.auftrag_id);
  if(da)zeichne();else w.auftrag_id?show('auftrag',w.auftrag_id):show('kunde',kid);
  belegeSenden();
 });
}
const belegFinden=id=>{const q=Q.find(q=>q.id===id);return q?{...q.row,wartet:q}:Object.values(KD).flatMap(d=>d.belege).find(b=>b.id===id)};
async function belegZeigen(id){
 const b=belegFinden(id);if(!b)return;const a=auftragVon(b.auftrag_id);
 const darf=!b.wartet&&(chef()||!a||a.status==='offen');
 bogen(b.lieferant||'Rechnung',`<p class="note" style="margin:-6px 0 12px">${dDe(b.datum)}${b.nr?' · Nr. '+esc(b.nr):''} · ${b.betrag==null?'Betrag fehlt':eur(+b.betrag)+' netto'}${a?` · Pos. ${esc(a.pos)}`:''}${b.bemerkung?'<br>'+esc(b.bemerkung):''}</p>
 ${b.wartet?.fehler?`<div class="msg err">${esc(b.wartet.fehler)}</div>`:''}<div id="rBild" class="bild"><p class="note">Lade…</p></div>
 <div class="msg err" id="bogenM" hidden></div><div class="sheetbtns"><button class="btn" data-tu="zu">Schließen</button>${darf?`<button class="btn pri" id="bogenOk">Bearbeiten</button>`:''}${b.wartet?.fehler?'<button class="btn pri" id="rNochmal">Nochmal senden</button>':''}</div>
 ${darf||b.wartet?.fehler?'<div class="sheetbtns"><button class="btn" id="bogenDel">Rechnung löschen</button></div>':''}`);
 beiOk(async()=>belegBearbeiten(b));
 if($('rNochmal'))$('rNochmal').onclick=async()=>{delete b.wartet.fehler;await qPut(b.wartet);bogenZu();zeichne();belegeSenden()};
 zweimal('bogenDel',async()=>{
  const pfade=b.dateien.map(d=>d.pfad);
  if(b.wartet){await qDel(id)}else{online();const weg=gut(await sb.from('belege').delete().eq('id',id).select('id'));if(!weg.length)throw eigen('Dafür fehlt die Berechtigung.');
   KD[b.kunde_id].belege=KD[b.kunde_id].belege.filter(x=>x.id!==id)}
  sb.storage.from('belege').remove(pfade).then(r=>{if(r.error)console.warn(r.error)},()=>{});
  bogenZu();toast('Rechnung gelöscht');zeichne();
 });
 dateienZeigen(b);
}
async function dateienZeigen(b){
 const el=$('rBild');
 try{
  const urls=b.wartet?b.wartet.seiten.map(s=>URL.createObjectURL(s.blob)):gut(await sb.storage.from('belege').createSignedUrls(b.dateien.map(d=>d.pfad),600)).map(x=>x.signedUrl);
  if(!el.isConnected)return;
  el.innerHTML=b.dateien.map((d,i)=>!urls[i]?'<p class="msg err">Datei nicht gefunden.</p>':d.typ==='application/pdf'?`<a class="scanbtn" target="_blank" rel="noopener" href="${esc(urls[i])}">PDF öffnen</a>`
   :`<a target="_blank" rel="noopener" href="${esc(urls[i])}"><img src="${esc(urls[i])}" alt="Seite ${i+1}"></a>`).join('');
 }catch(e){if(el.isConnected)el.innerHTML=`<p class="msg err">${esc(fehlerText(e))}</p>`}
}
function belegBearbeiten(b){
 bogen('Rechnung bearbeiten',belegFelder(b.kunde_id,b)+knoepfe());
 beiOk(async()=>{const w=belegWerte();online();const neu=gut(await sb.from('belege').update(w).eq('id',b.id).select().single());
  const kd=KD[b.kunde_id];kd.belege=kd.belege.map(x=>x.id===b.id?neu:x);bogenZu();toast('Gespeichert');zeichne()});
}

/* ---------- Aufmaß, Fotos und Pläne: immer an einer Position (sehen alle Freigeschalteten) ---------- */
const UART={aufmass:'Aufmaß',foto:'Foto',plan:'Plan / PDF'},U_MAX=6;
let uZiel=null,uAlle=null;
function unterlagenVon(kid,aid){const inQ=new Set(Q.map(q=>q.id));
 return[...Q.filter(q=>q.tab==='unterlagen').map(q=>({...q.row,wartet:q})),...(KD[kid]?.unterlagen||[]).filter(u=>!inQ.has(u.id))].filter(u=>u.auftrag_id===aid)}
function unterlagenTeil(a){
 const kid=a.kunde_id,l=unterlagenVon(kid,a.id),alle=uAlle===a.id||l.length<=U_MAX,darf=a.status==='offen'||chef();
 const kachel=u=>{const m=u.dateien.find(d=>d.mini?.startsWith('data:image/jpeg;base64,')),n=u.dateien.length;
  return`<button class="ubild" data-tu="uZeigen" data-id="${esc(u.id)}">${m?`<img src="${esc(m.mini)}" alt="">`:'<i>PDF</i>'}<b>${esc(u.bemerkung||UART[u.art])}</b><span>${u.wartet?.fehler?'<em class="rot">abgelehnt</em>':u.wartet?'wartet auf Netz':[u.bemerkung&&UART[u.art],n>1&&n+' Seiten'].filter(Boolean).join(' · ')}</span></button>`};
 return`<h2>Aufmaß &amp; Fotos${l.length?` (${l.length})`:''}</h2>
 ${l.length?`<div class="ugitter">${(alle?l:l.slice(0,U_MAX)).map(kachel).join('')}</div>${alle?'':`<button class="linkbtn" style="border:0;padding-left:0" data-tu="uAlle">Alle ${l.length} anzeigen</button>`}`:KD[kid]?'':'<p class="note">Lade…</p>'}
 ${darf?`<div class="actions gleich" style="margin-top:${l.length?12:0}px"><button class="big hand flach" data-tu="uKamera" data-id="${esc(a.id)}">${I('<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.500"/>')}Kamera</button><button class="big hand flach" data-tu="uWahl" data-id="${esc(a.id)}">${I('<path d="M6 3h8l4 4v14H6zM14 3v4h4M12 17v-6M9.500 13.500L12 11l2.500 2.500"/>')}PDF / Datei</button></div>`:''}`;
}
function uStart(feldId,aid){uZiel=aid;$(feldId).click()}
for(const x of['uKam','uDatei'])$(x).onchange=ev=>{const fs=[...ev.target.files];ev.target.value='';const a=auftragVon(uZiel);if(fs.length&&a)unterlageBogen(a,fs)};
const unterlageFelder=(kid,u)=>`<div class="f"><label>Was ist das?</label><div class="chips klein" id="uArt" style="margin:0">${Object.entries(UART).map(([k,t])=>`<button type="button" data-tu="uArt" data-id="${k}" aria-pressed="${k===u.art}">${t}</button>`).join('')}</div></div>
 <div class="f"><label for="uBem">Bemerkung / Maße (optional)</label><textarea id="uBem" placeholder="z. B. Nische 243 × 60 cm, Wand schief">${esc(u.bemerkung)}</textarea></div>
 <div class="f"><label for="rAuf">Gehört zu</label><select id="rAuf">${auftragOptionen(kid,u.auftrag_id,true)}</select></div>`;
const unterlageWerte=()=>({art:$('uArt').querySelector('[aria-pressed=true]').dataset.id,bemerkung:$('uBem').value.trim(),auftrag_id:$('rAuf').value});
function unterlageBogen(a,dateien){
 const kid=a.kunde_id,id=neueId(),k=kundeVon(kid),seiten=[],pdf=dateien.every(f=>f.type==='application/pdf'||/\.pdf$/i.test(f.name));
 bogen('Aufmaß / Foto ablegen',`<p class="note" style="margin:-6px 0 12px">${esc(k.name)} · ${esc(k.nr)} · Pos. ${esc(a.pos)} ${esc(a.titel)}</p>${SEITENWAHL}${unterlageFelder(kid,{art:pdf?'plan':'foto',auftrag_id:a.id})}${knoepfe()}`);
 $('rFoto').parentElement.firstChild.textContent='Noch ein Foto';seitenWahl(seiten)(dateien);
 beiOk(async()=>{
  if(!seiten.length)throw eigen('Bitte erst ein Foto machen oder eine PDF wählen.');
  const w=unterlageWerte(),s=mitPfad(id,seiten);
  await inSchlange({id,uid:me,tab:'unterlagen',seiten:s,row:{id,kunde_id:kid,...w,created_by:me,created_at:new Date().toISOString(),dateien:s.map(({pfad,typ,mini})=>({pfad,typ,...(mini?{mini}:{})}))}});
  bogenZu();toast(navigator.onLine?'Abgelegt':'Gespeichert – wird mit Netz hochgeladen');
  if(route.id!==w.auftrag_id)show('auftrag',w.auftrag_id);else zeichne();
  belegeSenden();
 });
}
function unterlageZeigen(id){
 const u=unterlagenVon(kundeDerSeite(),route.id).find(x=>x.id===id);if(!u)return;const a=auftragVon(u.auftrag_id),f=u.wartet?.fehler;
 const darf=!u.wartet&&(chef()||(u.created_by===me&&a?.status==='offen'));
 bogen(UART[u.art],`<p class="note" style="margin:-6px 0 12px">${new Date(u.created_at).toLocaleDateString('de-DE')} · Pos. ${esc(a?.pos)} ${esc(a?.titel)}</p>${u.bemerkung?`<div class="bem" style="margin:0 0 12px">${esc(u.bemerkung)}</div>`:''}
 ${f?`<div class="msg err">${esc(f)}</div>`:''}<div id="rBild" class="bild"><p class="note">Lade…</p></div>
 <div class="msg err" id="bogenM" hidden></div><div class="sheetbtns"><button class="btn" data-tu="zu">Schließen</button>${darf?'<button class="btn pri" id="bogenOk">Bearbeiten</button>':''}${f?'<button class="btn pri" id="rNochmal">Nochmal senden</button>':''}</div>
 ${darf||f?'<div class="sheetbtns"><button class="btn" id="bogenDel">Löschen</button></div>':''}`);
 beiOk(async()=>{
  bogen('Aufmaß / Foto bearbeiten',unterlageFelder(u.kunde_id,u)+knoepfe());
  beiOk(async()=>{const w=unterlageWerte();online();const neu=gut(await sb.from('unterlagen').update(w).eq('id',id).select().single());
   const kd=KD[u.kunde_id];kd.unterlagen=kd.unterlagen.map(x=>x.id===id?neu:x);bogenZu();toast('Gespeichert');zeichne()})});
 if($('rNochmal'))$('rNochmal').onclick=async()=>{delete u.wartet.fehler;await qPut(u.wartet);bogenZu();zeichne();belegeSenden()};
 zweimal('bogenDel',async()=>{
  if(u.wartet)await qDel(id);else{online();if(!gut(await sb.from('unterlagen').delete().eq('id',id).select('id')).length)throw eigen('Dafür fehlt die Berechtigung.');
   KD[u.kunde_id].unterlagen=KD[u.kunde_id].unterlagen.filter(x=>x.id!==id)}
  sb.storage.from('belege').remove(u.dateien.map(d=>d.pfad)).then(r=>{if(r.error)console.warn(r.error)},()=>{});
  bogenZu();toast('Gelöscht');zeichne()});
 dateienZeigen(u);
}

/* ---------- Material aus der Preisliste ---------- */
const EINHEIT=['m²','m','Stück','Paar','kg','Liter'],GRUPPE=['Platten','Kanten','Beschläge','Oberfläche','Sonstiges'];
const zeit=m=>m?` · ${Math.floor(Math.round(m)/60)} Std. ${Math.round(m)%60} Min.`:'';
const mZahl=n=>(+n).toLocaleString('de-DE',{maximumFractionDigits:3});
const mSumme=m=>m.preis==null?null:cent(m.menge*m.preis);
const materialVon=a=>(KD[a.kunde_id]?.material||[]).filter(m=>m.auftrag_id===a.id);
const matKarte=m=>`<button class="card" data-tu="matZeigen" data-id="${esc(m.id)}"><div><div class="k">${esc(m.name)}</div><div class="m">${mZahl(m.menge)} ${esc(m.einheit)}${chef()&&m.preis!=null?' × '+eur(+m.preis):''} · ${dDe(m.datum)}</div></div>${chef()?`<div class="h klein">${m.preis==null?'<span class="badge chg">Preis fehlt</span>':eur(mSumme(m))}</div>`:''}</button>`;
/** Gleiches Material zum gleichen Preis zusammenfassen; die Summe bleibt die Summe der Einzelbeträge */
function matGruppen(l){const g=new Map();for(const m of l){const k=JSON.stringify([m.name,m.einheit,m.preis]),x=g.get(k)||{...m,menge:0,summe:0};x.menge+=+m.menge;x.summe=cent(x.summe+(mSumme(m)||0));g.set(k,x)}return[...g.values()]}
function menge(s){s=String(s??'').trim().replace(',','.');const n=/^\d+(\.\d+)?$/.test(s)?Math.round(+s*1000)/1000:NaN;return n>0&&n<1e6?n:NaN}
const optionen=(l,sel)=>l.map(e=>`<option ${e===sel?'selected':''}>${esc(e)}</option>`).join('');
const artikelGruppen=()=>[...new Set([...GRUPPE,...B.artikel.map(a=>a.gruppe)])].map(g=>[g,B.artikel.filter(a=>a.gruppe===g)]).filter(([,l])=>l.length);

/* Geführt: 1. Material antippen  2. Mengen  3. Prüfen und speichern */
function matBogen(a){
 let s=0,wahl=[],q='',letzte='';const k=kundeVon(a.kunde_id);
 const kopf=t=>`<div class="steps">${[0,1,2].map(i=>`<i class="${i<=s?'on':''}"></i>`).join('')}</div><p class="stepq">Schritt ${s+1} von 3 · ${t}</p>`;
 const fuss=w=>`<div class="msg err" id="bogenM" hidden></div><div class="wiz"><button class="btn" id="mZur">${s?'Zurück':'Abbrechen'}</button><button class="btn pri" id="bogenOk">${w}</button></div>`;
 const liste=()=>{const w=q.toLowerCase().split(/\s+/).filter(Boolean);
  $('mListe').innerHTML=artikelGruppen().map(([g,l])=>{const t=l.filter(x=>w.every(y=>(x.name+' '+g).toLowerCase().includes(y)));
   return t.length?`<h4>${esc(g)}</h4>`+t.map(x=>`<button type="button" class="artikel" data-art="${esc(x.id)}" aria-pressed="${wahl.some(z=>z.artikel_id===x.id)}"><i></i><b>${esc(x.name)}</b><span>${chef()&&x.preis!=null?eur(+x.preis)+' / ':'je '}${esc(x.einheit)}</span></button>`).join(''):''}).join('')||'<p class="note">Nichts gefunden – unten als anderes Material hinzufügen.</p>';
  $('bogenOk').textContent=wahl.length?`Weiter (${wahl.length})`:'Weiter'};
 const mengenLesen=()=>wahl.forEach((z,i)=>{z.mText=$('mm'+i).value;if($('mp'+i))z.pText=$('mp'+i).value});
 function zeig(){
  if(s===0){
   bogen('Material eintragen',`${kopf('Was wurde gebraucht?')}<p class="note" style="margin:-4px 0 10px">${esc(k.name)} · ${esc(auftragName(a))}. Du kannst mehrere antippen.</p>
   <div class="f"><label for="mSuche">Material suchen</label><input id="mSuche" type="search" value="${esc(q)}" placeholder="z. B. Spanplatte weiß" autocomplete="off"></div><div class="katalog" id="mListe"></div>
   ${wahl.filter(z=>!z.artikel_id).map(z=>`<div class="msg" style="margin-bottom:8px">Zusätzlich gewählt: ${esc(z.name)}${z.pText?` · ${esc(z.pText)} € / `:' · je '}${esc(z.einheit)}</div>`).join('')}
   ${chef()?'<button type="button" class="linkbtn" style="border:0;padding-left:0" data-tu="zuPreisen">Preise ändern oder Material dauerhaft anlegen ›</button>':''}<details><summary>Anderes Material, das nicht in der Liste steht</summary><div class="two">${feld('mName','Bezeichnung','')}<div class="f"><label for="mEin">Einheit</label><select id="mEin">${optionen(EINHEIT)}</select></div></div>${chef()?`${feld('mPreis','Preis netto je Einheit (€)','','inputmode="decimal" placeholder="z. B. 14,90"')}<label class="frei" style="margin-bottom:10px"><input type="checkbox" id="mListeRein">Auch in die Preisliste aufnehmen</label>`:''}<button type="button" class="btn" id="mDazu">Hinzufügen</button></details>${fuss('Weiter')}`);
   liste();$('mSuche').oninput=()=>{q=$('mSuche').value;liste()};
   $('mListe').onclick=ev=>{const b=ev.target.closest('[data-art]');if(!b)return;const id=b.dataset.art,x=B.artikel.find(y=>y.id===id);
    wahl=wahl.some(z=>z.artikel_id===id)?wahl.filter(z=>z.artikel_id!==id):[...wahl,{id:neueId(),artikel_id:id,name:x.name,einheit:x.einheit,pText:geldEin(x.preis)}];
    b.setAttribute('aria-pressed',wahl.some(z=>z.artikel_id===id));$('bogenOk').textContent=wahl.length?`Weiter (${wahl.length})`:'Weiter'};
   beiOk(async()=>{const n=$('mName').value.trim(),e=$('mEin').value;if(!n)throw eigen('Bitte eine Bezeichnung eintragen.');
    const p=chef()?preisLesen($('mPreis').value):null;let aid=null;
    if($('mListeRein')?.checked)aid=(await artikelSpeichern({id:neueId(),name:n,einheit:e,gruppe:'Sonstiges'},p)).id;
    wahl.push({id:neueId(),artikel_id:aid,name:n,einheit:e,pText:geldEin(p)});zeig();toast(aid?'Gewählt und in der Preisliste gespeichert':'Hinzugefügt')},'mDazu');
   beiOk(async()=>{if($('mName').value.trim())throw eigen('Bei „Anderes Material“ noch auf Hinzufügen tippen.');if(!wahl.length)throw eigen('Bitte mindestens ein Material antippen.');s=1;zeig()});
  }else if(s===1){
   bogen('Material eintragen',kopf('Wie viel davon?')+wahl.map((z,i)=>`<div class="mzeile"><div class="kopf"><b>${esc(z.name)}</b><span class="note" style="margin:0" id="ms${i}"></span></div><div class="${chef()?'two':''}">${feld('mm'+i,`Menge in ${esc(z.einheit)}`,z.mText??'','inputmode="decimal" placeholder="z. B. 12,5"')}${chef()?feld('mp'+i,`Preis netto je ${esc(z.einheit)}`,z.pText,'inputmode="decimal"'):''}</div></div>`).join('')+fuss('Weiter'));
   const sum=()=>{if(chef())wahl.forEach((z,i)=>{const m=menge($('mm'+i).value),p=geld($('mp'+i).value);$('ms'+i).textContent=m>0&&p!=null&&!Number.isNaN(p)?eur(cent(m*p)):''})};
   $('bogenI').oninput=sum;sum();
   beiOk(async()=>{mengenLesen();for(const z of wahl){z.menge=menge(z.mText);if(Number.isNaN(z.menge))throw eigen(`Bitte bei „${z.name}“ eine Menge eintragen, z. B. 12,5.`);
    if(chef()){z.preis=geld(z.pText);if(Number.isNaN(z.preis)||z.preis<0||z.preis>=1e6)throw eigen(`Den Preis bei „${z.name}“ kann ich nicht lesen.`)}}s=2;zeig()});
  }else{
   const ges=wahl.reduce((x,z)=>x+(mSumme(z)||0),0),ohne=wahl.filter(z=>z.preis==null).length;$('bogenI').oninput=null;
   bogen('Material eintragen',`${kopf('Stimmt alles?')}<p class="note" style="margin:-4px 0 10px">${esc(k.name)} · ${esc(k.nr)} · Pos. ${esc(a.pos)} ${esc(a.titel)}</p>${wahl.map(z=>`<div class="mzeile"><div class="kopf"><b>${esc(z.name)}</b><b>${chef()?z.preis==null?'Preis fehlt':eur(mSumme(z)):''}</b></div><div class="note" style="margin:0">${mZahl(z.menge)} ${esc(z.einheit)}${chef()&&z.preis!=null?' × '+eur(z.preis):''}</div></div>`).join('')}
    ${chef()?`<div class="summe" style="margin:0 0 12px"><span>Material netto</span><b>${eur(cent(ges))}</b></div>${ohne?`<p class="note" style="margin-bottom:12px">${ohne} ohne Preis – kannst du später nachtragen.</p>`:''}`:''}
    <p class="note" style="margin:0 0 12px">Nur eintragen, was nicht schon als Rechnung bei diesem Auftrag liegt – sonst zählt es doppelt.</p>${fuss('Speichern')}`);
   beiOk(async()=>{online();
    const r=await sb.rpc('material_buchen',{auftrag:a.id,tag:today(),zeilen:wahl.map(z=>({id:z.id,artikel_id:z.artikel_id,name:z.name,einheit:z.einheit,menge:z.menge,...(chef()?{preis:z.preis}:{})}))});
    if(r.error)throw r.error;bogenZu();toast('Material eingetragen');if(route.v!=='auftrag'||route.id!==a.id)show('auftrag',a.id);await ladeKunde(a.kunde_id)});
  }
  if(s!==1)$('bogenI').oninput=null;
  $('mZur').onclick=()=>{if(!s){bogenZu();return}if(s===1)mengenLesen();s--;zeig()};
 }
 zeig();
}
function matBearbeiten(id){
 const m=Object.values(KD).flatMap(d=>d.material||[]).find(x=>x.id===id);if(!m)return;const a=auftragVon(m.auftrag_id);
 if(!chef()&&a?.status!=='offen'){toast('Der Auftrag ist beendet');return}
 bogen(m.name,`<div class="${chef()?'two':''}">${feld('mmE',`Menge in ${esc(m.einheit)}`,String(m.menge).replace('.',','),'inputmode="decimal"')}${chef()?feld('mpE',`Preis netto je ${esc(m.einheit)}`,geldEin(m.preis),'inputmode="decimal"'):''}</div>${knoepfe('Material löschen')}`);
 beiOk(async()=>{const n=menge($('mmE').value),p=chef()?geld($('mpE').value):null;if(Number.isNaN(n))throw eigen('Bitte eine Menge eintragen, z. B. 12,5.');
  if(Number.isNaN(p)||p<0||p>=1e6)throw eigen('Den Preis kann ich nicht lesen – z. B. 14,90 eintragen.');online();
  gut(await sb.from('material').update({menge:n}).eq('id',id).select().single());
  if(chef())gut(await sb.from('material_preise').upsert({material_id:id,kunde_id:m.kunde_id,preis:p},{onConflict:'material_id'}));
  bogenZu();toast('Gespeichert');await ladeKunde(m.kunde_id)});
 zweimal('bogenDel',async()=>{online();if(!gut(await sb.from('material').delete().eq('id',id).select('id')).length)throw eigen('Dafür fehlt die Berechtigung.');bogenZu();toast('Material gelöscht');await ladeKunde(m.kunde_id)});
}

/* ---------- Preisliste und Lieferanten (Chef) ---------- */
function renderPreise(){
 const el=$('v-preise');if(!chef()){el.innerHTML='<div class="empty">Nicht verfügbar.</div>';return}
 if(el.contains(document.activeElement)&&document.activeElement.tagName==='INPUT')return; // nicht beim Tippen neu aufbauen
 el.innerHTML=`${hinweis()}<p class="note" style="margin:0 0 4px">Tippe rechts in ein Preisfeld, um den Preis zu ändern, oder auf den Namen, um Bezeichnung und Einheit zu ändern. Alle Preise netto. Sie gelten für neue Einträge, schon eingetragenes Material behält seinen Preis.</p>
 ${DEMO?'<div class="msg err" style="margin-top:10px">Die Preise hier sind nur erfundene Beispiele. In deiner echten App sind die Felder leer und du trägst deine eigenen ein.</div>':''}
 <button class="btn pri" style="margin-top:12px" data-tu="artNeu">+ Neues Material</button>
 ${artikelGruppen().map(([g,l])=>`<h2>${esc(g)}</h2><div class="visit" style="gap:0">${l.map(x=>`<div class="pzeile"><button class="pname" data-tu="artBearb" data-id="${esc(x.id)}"><b>${esc(x.name)}</b><small>€ je ${esc(x.einheit)} · ändern</small></button><input data-preis="${esc(x.id)}" value="${geldEin(x.preis)}" inputmode="decimal" placeholder="–" aria-label="Preis ${esc(x.name)}"><button data-tu="artWeg" data-id="${esc(x.id)}" aria-label="${esc(x.name)} löschen">×</button></div>`).join('')}</div>`).join('')}
 <h2>Lieferanten</h2><p class="note" style="margin:-4px 0 10px">Diese Auswahl erscheint beim Rechnung ablegen.</p>
 ${B.lieferanten.map(l=>`<div class="presetrow"><div class="card" style="flex:1"><b>${esc(l.name)}</b></div><button data-tu="liefWeg" data-id="${esc(l.id)}" aria-label="${esc(l.name)} löschen">×</button></div>`).join('')}
 <div class="presetrow"><input id="lNeu" placeholder="Neuer Lieferant" aria-label="Neuer Lieferant" autocomplete="off"><button data-tu="liefNeu" aria-label="Hinzufügen">+</button></div>`;
}
$('v-preise').addEventListener('change',async ev=>{
 const i=ev.target.closest('[data-preis]');if(!i)return;const x=B.artikel.find(y=>y.id===i.dataset.preis),p=geld(i.value);
 if(Number.isNaN(p)||p<0||p>=1e6){toast('Bitte einen Preis eintragen, z. B. 14,90');i.value=geldEin(x.preis);return}
 try{online();gut(await sb.from('artikel_preise').upsert({artikel_id:x.id,preis:p},{onConflict:'artikel_id'}));x.preis=p;toast('Preis gespeichert')}catch(e){toast(e.eigen||fehlerText(e))}
 i.value=geldEin(x.preis);
});
function preisLesen(t){const p=geld(t);if(Number.isNaN(p)||p<0||p>=1e6)throw eigen('Den Preis kann ich nicht lesen – z. B. 14,90 eintragen.');return p}
async function artikelSpeichern(z,p){
 online();const alt=B.artikel.find(x=>x.id===z.id);
 z={sort:alt?.sort??Math.max(0,...B.artikel.map(x=>x.sort))+1,...z};
 gut(await sb.from('artikel').upsert(z).select().single());gut(await sb.from('artikel_preise').upsert({artikel_id:z.id,preis:p},{onConflict:'artikel_id'}));
 const neu={...z,preis:p};B.artikel=alt?B.artikel.map(x=>x.id===z.id?neu:x):[...B.artikel,neu];return neu;
}
function artikelBogen(x){
 const id=x?.id||neueId();
 bogen(x?'Material ändern':'Neues Material',`${feld('nName','Bezeichnung',x?.name,'placeholder="z. B. Spanplatte weiß 19 mm"')}<div class="two"><div class="f"><label for="nGr">Gruppe</label><select id="nGr">${optionen([...new Set([...GRUPPE,...(x?[x.gruppe]:[])])],x?.gruppe)}</select></div><div class="f"><label for="nEin">Einheit</label><select id="nEin">${optionen([...new Set([...EINHEIT,...(x?[x.einheit]:[])])],x?.einheit)}</select></div></div>${feld('nPreis','Preis netto je Einheit (€)',geldEin(x?.preis),'inputmode="decimal"')}${knoepfe()}`);
 beiOk(async()=>{const name=$('nName').value.trim();if(!name)throw eigen('Bitte eine Bezeichnung eintragen.');
  await artikelSpeichern({id,name,gruppe:$('nGr').value,einheit:$('nEin').value},preisLesen($('nPreis').value));bogenZu();toast('Gespeichert');zeichne()});
}
async function artikelWeg(id){
 const x=B.artikel.find(y=>y.id===id);
 try{online();gut(await sb.from('artikel').delete().eq('id',id));B.artikel=B.artikel.filter(y=>y.id!==id);zeichne();
  toast('Gelöscht',async()=>{try{const{preis,...z}=x;gut(await sb.from('artikel').upsert(z).select().single());gut(await sb.from('artikel_preise').upsert({artikel_id:id,preis},{onConflict:'artikel_id'}));B.artikel.push(x);B.artikel.sort((a,b)=>a.sort-b.sort);zeichne()}catch(e){toast(fehlerText(e))}})}
 catch(e){toast(e.eigen||fehlerText(e))}
}
async function liefNeu(){
 const name=$('lNeu').value.trim();if(!name)return;
 if(B.lieferanten.some(l=>l.name.toLowerCase()===name.toLowerCase())){toast('Gibt es schon');return}
 try{online();const z=gut(await sb.from('lieferanten').insert({id:neueId(),name,sort:Math.max(0,...B.lieferanten.map(l=>l.sort))+1}).select().single());B.lieferanten.push(z);$('lNeu').blur();zeichne();toast('Lieferant angelegt')}catch(e){toast(e.eigen||fehlerText(e))}
}
async function liefWeg(id){
 const x=B.lieferanten.find(l=>l.id===id);
 try{online();gut(await sb.from('lieferanten').delete().eq('id',id));B.lieferanten=B.lieferanten.filter(l=>l.id!==id);zeichne();
  toast('Gelöscht',async()=>{try{gut(await sb.from('lieferanten').insert(x).select().single());B.lieferanten.push(x);B.lieferanten.sort((a,b)=>a.sort-b.sort);zeichne()}catch(e){toast(fehlerText(e))}})}
 catch(e){toast(e.eigen||fehlerText(e))}
}

/* ---------- Knöpfe ---------- */
async function setStatus(id,status){
 online();const z={status,fertig_am:status==='offen'?null:auftragVon(id).fertig_am||today()};
 setze('auftraege',gut(await sb.from('auftraege').update(z).eq('id',id).select().single()));
}
const mitToast=fn=>async(id,b)=>{b.disabled=true;try{await fn(id)}catch(e){console.warn(e);toast(e.eigen||fehlerText(e))}b.disabled=false};
const TU={
 uhrRichtig:()=>{const r=running();if(!r)return;openSheet(r);$('segMode').querySelector('[data-m=range]').click();$('eEnd').focus()},
 berichtZeigen:d=>{cur=d;show('heute')},berichtSenden:async(d,b)=>{b.disabled=true;await sendDay(d,false);if(route.v==='start')renderStart()},
 leuteJa:mitToast(leuteJa),leuteNein:id=>{leuteAblehnen(id);toast('Nicht freigegeben – geht später noch unter Chef → Team');renderStart()},
 uKamera:id=>uStart('uKam',id),uWahl:id=>uStart('uDatei',id),uZeigen:unterlageZeigen,uArt:(n,b)=>b.parentElement.querySelectorAll('button').forEach(x=>x.setAttribute('aria-pressed',x===b)),
 uAlle:()=>{uAlle=route.id;zeichne()},
 liefWahl:(n,b)=>{$('rLief').value=n;b.parentElement.querySelectorAll('button').forEach(x=>x.setAttribute('aria-pressed',x===b))},
 matNeu:id=>matBogen(auftragVon(id)),matZeigen:id=>matBearbeiten(id),artNeu:()=>artikelBogen(),artWeg:artikelWeg,liefNeu,liefWeg,
 zu:bogenZu,zuPreisen:()=>{bogenZu();show('preise')},artBearb:id=>artikelBogen(B.artikel.find(x=>x.id===id)),neuLaden:()=>ladeKunde(kundeDerSeite()),drucken:()=>{if(DEMO)toast('In der Vorschau kann Drucken gesperrt sein – in der fertigen App geht es');window.print()},
 stunden:()=>{cur=today();show('heute')},
 kundeNeu:()=>kundeBogen(),kundeBearb:id=>kundeBogen(kundeVon(id)),
 auftragNeu:id=>auftragBogen(id),auftragBearb:id=>auftragBogen(auftragVon(id).kunde_id,auftragVon(id)),
 belegKunde:id=>belegBogen(id,null),belegAuftrag:id=>belegBogen(auftragVon(id).kunde_id,id),belegZeigen,
 belegWahl:()=>{bogen('Rechnung ablegen',`<div class="f"><label for="wS">Für welchen Auftrag?</label><input id="wS" type="search" placeholder="Name oder Kundennummer" autocomplete="off"></div><div class="list wahl" id="wL"></div><p class="note">Rechnung ohne Auftrag? Dann unter Kunden den Kunden öffnen und dort ablegen.</p><div class="sheetbtns"><button class="btn" data-tu="zu">Abbrechen</button></div>`);
  auftragWahl($('wL'),$('wS'),id=>belegBogen(auftragVon(id).kunde_id,id))},
 buchen:id=>{cur=today();show('heute');openSheet(null,false);waehleFuerBuchung(id)},
 abKopieren:id=>copy(abschlussText(auftragVon(id)),'Abschluss'),
 beenden:mitToast(async id=>{
  online();const a=auftragVon(id);await ladeKunde(a.kunde_id);if(KD[a.kunde_id].fehler)throw eigen('Stunden und Rechnungen konnten nicht geladen werden – bitte nochmal versuchen.');
  const x=auswertung(a),data={werk:x.werk,mon:x.mon,material:x.material,saetze:{werk:B.betrieb.satz_werkstatt??null,mon:B.betrieb.satz_montage??null},am:Date.now()};
  gut(await sb.from('abschluesse').upsert({auftrag_id:id,data}));await setStatus(id,'fertig');
  KD[a.kunde_id].abschluss[id]=data;toast('Auftrag beendet');zeichne();window.scrollTo(0,0)}),
 abgerechnet:mitToast(async id=>{await setStatus(id,'abgerechnet');toast('Als abgerechnet abgehakt');zeichne()}),
 oeffnen:mitToast(async id=>{await setStatus(id,'offen');toast('Auftrag ist wieder offen');zeichne()})
};
for(const[id,f]of[['bWerk','satz_werkstatt'],['bMon','satz_montage']])$(id).addEventListener('change',async()=>{
 const v=geld($(id).value);
 if(Number.isNaN(v)||v<0){toast('Bitte einen Betrag eintragen, z. B. 58,50');$(id).value=geldEin(B.betrieb[f]);return}
 try{online();B.betrieb=gut(await sb.from('betrieb').update({[f]:v}).eq('id',1).select().single());toast('Gespeichert')}catch(e){toast(e.eigen||fehlerText(e))}
 $(id).value=geldEin(B.betrieb[f]);
});
