'use strict';
/* Demo-Modus: läuft, wenn in config.js kein Server eingetragen ist oder ?demo hinter der Adresse steht.
   Ersetzt Supabase durch erfundene Beispieldaten im Arbeitsspeicher – nach dem Neuladen ist alles wieder wie am Anfang. */
const DEMO_LIEFERANTEN=["Stadelbauer", "ZTG", "Häfele", "OPO", "ASAL", "Speedmaster", "Maier + Kaufmann", "Carl Götz", "Habisreutinger", "Würth"];
// Preise sind erfundene Beispiele
const DEMO_ARTIKEL=[["Spanplatte weiß 19 mm", "Platten", "m²", 14.9], ["Spanplatte weiß 16 mm", "Platten", "m²", 13.5], ["Spanplatte weiß 25 mm", "Platten", "m²", 19.9], ["Spanplatte Dekor 19 mm", "Platten", "m²", 22.5], ["Rückwand weiß 8 mm", "Platten", "m²", 8.9], ["MDF roh 19 mm", "Platten", "m²", 12.8], ["Multiplex Birke 18 mm", "Platten", "m²", 38], ["Kante weiß ABS 1 mm", "Kanten", "m", 0.6], ["Kante weiß ABS 2 mm", "Kanten", "m", 0.95], ["Kante Dekor ABS 1 mm", "Kanten", "m", 1.1], ["Topfband mit Dämpfung", "Beschläge", "Stück", 3.2], ["Schubkastenauszug mit Dämpfung", "Beschläge", "Paar", 24], ["Möbelgriff", "Beschläge", "Stück", 4.5], ["Bodenträger", "Beschläge", "Stück", 0.15], ["Sockelfuß verstellbar", "Beschläge", "Stück", 1.2], ["Kleiderstange", "Beschläge", "m", 6.5], ["Lack / Öl", "Oberfläche", "Liter", 28], ["Kleinmaterial (Schrauben, Dübel, Leim)", "Sonstiges", "Stück", 15]];
function demoSkizze(g){ // gemaltes Beispiel-Aufmaß
 const c=document.createElement('canvas');c.width=c.height=g;const x=c.getContext('2d');x.scale(g/240,g/240);
 x.fillStyle='#f4f1ea';x.fillRect(0,0,240,240);x.strokeStyle='#d9d3c6';for(let i=0;i<240;i+=20){x.beginPath();x.moveTo(i,0);x.lineTo(i,240);x.moveTo(0,i);x.lineTo(240,i);x.stroke()}
 x.strokeStyle='#1b3a6b';x.lineWidth=4;x.strokeRect(40,70,160,90);x.lineWidth=2;x.strokeRect(40,70,55,90);x.strokeRect(95,70,55,90);
 x.beginPath();x.moveTo(40,185);x.lineTo(200,185);x.moveTo(40,178);x.lineTo(40,192);x.moveTo(200,178);x.lineTo(200,192);x.stroke();
 x.fillStyle='#1b3a6b';x.font='bold 18px sans-serif';x.fillText('312 cm',90,210);x.fillText('Beispiel',84,45);return c;
}
function demoServer(){
 const ich='demo-'+Math.random().toString(36).slice(2),max='demo-max',J=today().slice(0,4),t=n=>addDays(today(),n);
 for(const k of Object.keys(localStorage))if(/^(bhstunden|betriebsheft)\..*demo-/.test(k))localStorage.removeItem(k);
 const jetzt=()=>new Date().toISOString();
 // letzte Arbeitstage
 const at=[];for(let d=t(-1);at.length<4;d=addDays(d,-1))if(sollMin(d))at.push(d);
 const kunde=(n,name,strasse,plz,ort,telefon,email,bemerkung)=>({id:'k'+n,nr:`${J}-${999+n}`,name,strasse,plz,ort,telefon,email,bemerkung,created_at:jetzt()});
 const auf=(id,k,pos,titel,beschreibung,status='offen',fertig_am=null)=>({id,kunde_id:k,pos,titel,beschreibung,status,fertig_am,created_at:jetzt()});
 const z=(id,aid,k,pos,art,von,bis,std,taet)=>{const x=T.kunden.find(y=>y.id===k);return{id,aid,kunde:x.name,kdnr:x.nr,pos,art,von,bis,std,taet}};
 const T={};
 T.profiles=[{id:ich,name:'Demo-Chef',email:'chef@beispiel.de',role:'chef',approved:true,settings:{}},{id:max,name:'Max Muster',email:'max@beispiel.de',role:'mitarbeiter',approved:true,settings:{}},{id:'demo-neu',name:'Nina Neu',email:'nina@beispiel.de',role:'mitarbeiter',approved:false,settings:{}}];
 T.kunden=[kunde(3,'Café Lindenhof','Marktplatz 4','70000','Musterstadt','0711 0000003','info@beispiel.de',''),
  kunde(2,'Familie Berger','Gartenweg 12','70000','Musterstadt','0711 0000002','berger@beispiel.de','Schlüssel beim Nachbarn, Hund im Haus'),
  kunde(1,'Muster Bau GmbH','Industriestr. 8','70001','Beispielheim','0711 0000001','buero@beispiel.de','Rechnung immer per E-Mail')];
 T.auftraege=[auf('a4','k3','1','Theke mit Rückwand','Eiche geölt, Aufmaß liegt vor'),auf('a2','k2','1','Einbauküche','Fronten weiß matt, Arbeitsplatte Eiche'),
  auf('a3','k2','2','Garderobe Flur',''),auf('a1','k1','1','Innentüren EG','5 Türen mit Zargen','fertig',at[1])];
 T.belege=[{id:'b1',kunde_id:'k2',auftrag_id:'a2',lieferant:'Holzhandel Beispiel',nr:'4711',datum:at[3],betrag:684.5,bemerkung:'Platten und Kanten'},
  {id:'b2',kunde_id:'k2',auftrag_id:'a2',lieferant:'Beschläge Muster',nr:'R-208',datum:at[2],betrag:219.9,bemerkung:'Scharniere, Auszüge'},
  {id:'b3',kunde_id:'k1',auftrag_id:'a1',lieferant:'Türenwerk Beispiel',nr:'88-120',datum:at[3],betrag:1290,bemerkung:''}].map(b=>({...b,created_by:ich,created_at:jetzt(),dateien:[{pfad:`demo/${b.id}.jpg`,typ:'image/jpeg'}]}));
 T.betrieb=[{id:1,satz_werkstatt:58,satz_montage:64}];
 T.abschluesse=[{auftrag_id:'a1',data:{werk:240,mon:450,material:1290,saetze:{werk:58,mon:64},am:Date.now()}}];
 T.lieferanten=DEMO_LIEFERANTEN.map((name,i)=>({id:'l'+i,name,sort:i+1}));
 T.artikel=DEMO_ARTIKEL.map(([name,gruppe,einheit],i)=>({id:'m'+i,name,gruppe,einheit,sort:i+1}));T.artikel_preise=DEMO_ARTIKEL.map((a,i)=>({artikel_id:'m'+i,preis:a[3]}));
 const mb=(id,ai,menge)=>({id,kunde_id:'k2',auftrag_id:'a3',artikel_id:'m'+ai,name:DEMO_ARTIKEL[ai][0],einheit:DEMO_ARTIKEL[ai][2],menge,datum:at[0],created_by:ich});
 T.material=[mb('mb1',0,9.5),mb('mb2',7,24),mb('mb3',10,8)];T.material_preise=T.material.map(m=>({material_id:m.id,kunde_id:'k2',preis:T.artikel_preise.find(p=>p.artikel_id===m.artikel_id).preis}));
 const un=(id,k,a,art,bemerkung,mini)=>({id,kunde_id:k,auftrag_id:a,art,bemerkung,created_by:max,created_at:jetzt(),dateien:[{pfad:`demo/${id}.jpg`,typ:'image/jpeg',mini}]});
 T.unterlagen=[un('u1','k2','a2','aufmass','Küchenzeile 312 × 60 cm',demoSkizze(240).toDataURL('image/jpeg',.7)),un('u2','k3','a4','aufmass','Theke 312 × 60 cm',demoSkizze(240).toDataURL('image/jpeg',.7))];
 const ber=(d,rows)=>({user_id:max,date:d,data:{name:'Max Muster',rows,netto:rows.reduce((s,r)=>s+r.std,0),gutschrift:0,status:'',pausen:'Frühstück 15 Min., Mittag 30 Min.',erledigt:d!==at[0],gesendet:Date.now(),text:''}});
 T.reports=[ber(at[3],[z('r1','a1','k1','1','Werkstatt','07:00','11:15',4,'Zuschnitt'),z('r2','a2','k2','1','Werkstatt','11:15','16:00',4.25,'Zuschnitt, CNC-Arbeit')]),
  ber(at[2],[z('r3','a1','k1','1','Montage','07:00','15:15',7.5,'Montage beim Kunden')]),ber(at[1],[z('r4','a2','k2','1','Werkstatt','07:00','15:45',8,'Zusammenbau')]),
  ber(at[0],[z('r5','a2','k2','1','Montage','07:00','14:15',6.5,'Montage beim Kunden')])];
 const e={id:'e1',date:at[0],created:1,kunde:'Café Lindenhof',kdnr:`${J}-1002`,pos:'1',aid:'a4',art:'Werkstatt',start:'07:00',end:'11:15',hours:null,tasks:['Zuschnitt'],note:'',u:1};
 T.entries=[{id:'e1',user_id:ich,date:e.date,data:e}];T.days=[];
 const pk={artikel_preise:['artikel_id'],material_preise:['material_id'],abschluesse:['auftrag_id'],days:['user_id','date'],reports:['user_id','date']},dateien=new Map();
 const kopie=x=>JSON.parse(JSON.stringify(x));
 function abfrage(name,quelle){
  let tu='select',w=null,f=[],ord=[],einz='',bereich=null;
  const erg=()=>{
   let l=quelle?quelle():T[name];const trifft=r=>f.every(g=>g(r));
   if(tu==='insert'||tu==='upsert'){
    const neu=kopie(w),keys=pk[name]||['id'];
    if(neu.user_id===undefined&&['entries','days','reports'].includes(name))neu.user_id=ich;
    const alt=l.find(r=>keys.every(k=>r[k]===neu[k]));
    if(alt){if(tu==='insert')return{data:null,error:{code:'23505',message:'doppelt'}};Object.assign(alt,neu);l=[alt]}
    else{
     if(name==='kunden')neu.nr=`${J}-${Math.max(999,...T.kunden.map(k=>+k.nr.slice(5)))+1}`;
     if(name==='auftraege')Object.assign(neu,{status:'offen',fertig_am:null,beschreibung:neu.beschreibung||''});
     neu.created_at=jetzt();T[name].push(neu);l=[neu]}
   }else if(tu==='update'){l=l.filter(trifft);l.forEach(r=>Object.assign(r,kopie(w)))}
   else if(tu==='delete'){l=l.filter(trifft);
    if(name==='kunden'&&l.some(k=>T.auftraege.concat(T.belege,T.unterlagen).some(x=>x.kunde_id===k.id)))return{data:null,error:{code:'23503',message:''}};
    T[name]=T[name].filter(r=>!l.includes(r));
    if(name==='material')T.material_preise=T.material_preise.filter(p=>T.material.some(m=>m.id===p.material_id))}
   else l=l.filter(trifft);
   l=[...l];if(ord.length)l.sort((a,b)=>{for(const[k,auf]of ord){const c=String(a[k]).localeCompare(String(b[k]),'de',{numeric:true});if(c)return auf?c:-c}return 0});
   if(bereich)l=l.slice(bereich[0],bereich[1]+1);
   l=kopie(l);
   return einz?l[0]||einz==='vielleicht'?{data:l[0]||null,error:null}:{data:null,error:{message:'nicht gefunden'}}:{data:l,error:null};
  };
  const q={select:()=>q,insert:x=>(tu='insert',w=x,q),upsert:x=>(tu='upsert',w=x,q),update:x=>(tu='update',w=x,q),delete:()=>(tu='delete',q),
   eq:(k,v)=>(f.push(r=>r[k]===v),q),gte:(k,v)=>(f.push(r=>r[k]>=v),q),in:(k,v)=>(f.push(r=>v.includes(r[k])),q),
   order:(k,o)=>(ord.push([k,o?.ascending!==false]),q),range:(a,b)=>(bereich=[a,b],q),single:()=>(einz='ja',q),maybeSingle:()=>(einz='vielleicht',q),
   then:(ok,nein)=>Promise.resolve().then(erg).then(ok,nein)};
  return q;
 }
 const stunden=kid=>()=>{const nr=ziff(T.kunden.find(k=>k.id===kid)?.nr),passtK=r=>r.aid?T.auftraege.some(a=>a.id===r.aid&&a.kunde_id===kid):ziff(r.kdnr)===nr,nm=id=>T.profiles.find(p=>p.id===id)?.name;
  return[...T.reports.flatMap(b=>(b.data.rows||[]).filter(passtK).map(r=>({user_id:b.user_id,name:nm(b.user_id),date:b.date,gesendet:true,r}))),
   ...T.entries.filter(x=>!x.data.del&&passtK(x.data)&&!T.reports.some(b=>b.user_id===x.user_id&&b.date===x.date)).map(x=>({user_id:x.user_id,name:nm(x.user_id),date:x.date,gesendet:false,r:{...x.data,live:true,pausen:T.days?.find(d=>d.user_id===x.user_id&&d.date===x.date)?.data.pauses}}))]};
 function musterBild(pfad){ // gemalte Beispielrechnung
  if(T.unterlagen.some(u=>u.dateien.some(d=>d.pfad===pfad)))return new Promise(ok=>demoSkizze(900).toBlob(ok,'image/jpeg',.85));
  const b=T.belege.find(x=>x.dateien.some(d=>d.pfad===pfad)),c=document.createElement('canvas');c.width=600;c.height=780;const x=c.getContext('2d');
  x.fillStyle='#fff';x.fillRect(0,0,600,780);x.fillStyle='#222';x.font='bold 30px sans-serif';x.fillText(b?.lieferant||'Lieferant',50,80);
  x.font='20px sans-serif';x.fillText('Rechnung Nr. '+(b?.nr||''),50,170);x.fillText('Datum: '+dDe(b?.datum),50,202);x.fillText(b?.bemerkung||'Material',50,300);x.fillText(eur(b?.betrag||0),420,300);
  x.fillRect(50,325,500,2);x.font='bold 22px sans-serif';x.fillText('Summe netto',50,365);x.fillText(eur(b?.betrag||0),420,365);x.fillStyle='#bbb';x.font='bold 60px sans-serif';x.fillText('BEISPIEL',150,600);
  return new Promise(ok=>c.toBlob(ok,'image/jpeg',.85));
 }
 return{ich,sb:{
  from:n=>abfrage(n),
  rpc:(n,p)=>n==='kunde_stunden'?abfrage('',stunden(p.kid)):n==='material_buchen'?Promise.resolve().then(()=>{const a=T.auftraege.find(x=>x.id===p.auftrag);for(const z of kopie(p.zeilen)){if(T.material.some(m=>m.id===z.id))continue;const{preis,...m}=z;T.material.push({...m,kunde_id:a.kunde_id,auftrag_id:a.id,datum:p.tag,created_by:ich});T.material_preise.push({material_id:z.id,kunde_id:a.kunde_id,preis:preis??null})}return{data:null,error:null}}):Promise.resolve({data:null,error:null}),
  storage:{from:()=>({upload:async(p,b)=>{dateien.set(p,b);return{data:{path:p},error:null}},remove:async l=>{l.forEach(p=>dateien.delete(p));return{data:[],error:null}},
   createSignedUrls:async l=>({data:await Promise.all(l.map(async p=>({path:p,signedUrl:URL.createObjectURL(dateien.get(p)||await musterBild(p))}))),error:null})})},
  channel:()=>{const c={on:()=>c,subscribe:()=>c};return c},removeChannel(){},
  auth:{signOut:async()=>{toast('In der Demo gibt es keine Anmeldung')}}
 }};
}
