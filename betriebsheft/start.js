'use strict';
/* App starten – wird als letztes geladen */
const DEMO=!CFG.url||!CFG.key||new URLSearchParams(location.search).has('demo');
if(DEMO){
 const d=demoServer();sb=d.sb;$('demo').hidden=false;
 onLogin({user:{id:d.ich,email:'chef@beispiel.de'}});
}else{
 sb=supabase.createClient(CFG.url,CFG.key,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
 sb.auth.onAuthStateChange((ev,session)=>{
  if(ev==='PASSWORD_RECOVERY'){authMode='newpw';showAuth('Bitte ein neues Passwort eingeben.');return}
  if(session)setTimeout(()=>onLogin(session),0);else if(ev==='SIGNED_OUT'||ev==='INITIAL_SESSION')onLogout();
 });
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&me){render();flush();if(chef())loadChef();belegeSenden();betriebLaden()}});
}
