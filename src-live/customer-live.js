/* ---------- live backend (Supabase). The demo account stays local; every other account is real. ---------- */
const SB_URL='https://ajrpnskntpwwtjefmxuz.supabase.co',SB_KEY='sb_publishable_0p6Ll3ZIzoojLGi-QWub2Q_R2Xa2m3v';
const sb=(()=>{try{return window.supabase&&window.supabase.createClient(SB_URL,SB_KEY,{auth:{storageKey:'wp-sb',persistSession:true,autoRefreshToken:true}})}catch(e){return null}})();
let LV=null,LTK=[],LBC=[];
const KYCN={none:1,rejected:1,pending:2,verified:3};
const ISO=/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/;
const revive=(k,v)=>typeof v==='string'&&ISO.test(v)?new Date(v):v;
const PK=['cards','tx','wtx','subs','keys','ips','hookLog','orders','holders','groups','gmeta','subRem','mainRem','remHist','rem','sec','tg','hook','np'];
const snap=()=>JSON.stringify({...Object.fromEntries(PK.map(k=>[k,k==='rem'?S.rem.slice(0,120):S[k]])),prof:{name:S.prof.name,tz:S.prof.tz}});
const sbErr=e=>{const m=String(e&&(e.message||e.error_description||e)||'');return /insufficient/i.test(m)?t('insuff'):/minimum/i.test(m)?m:/network|fetch/i.test(m)?t('netErr'):m||t('netErr')};
const shortAddr=a=>a&&a.length>14?a.slice(0,6)+'…'+a.slice(-4):a||'—';
const mapDep=d=>({id:'DP'+d.id,dbid:d.id,m:(d.network==='USDC'?'USDC-ERC20':'USDT-'+d.network)+(d.manual?' · manual':''),amt:+d.amount,fee:+d.fee,txid:d.txid?(d.txid.length>18?d.txid.slice(0,18)+'…':d.txid):'—',st:d.status==='completed'?'success':d.status==='rejected'?'rejected':d.manual?'review':'pending',note:d.note||'',time:new Date(d.created_at)});
const mapWd=w=>({id:'WD'+w.id,dbid:w.id,m:w.method==='BANK'?'Bank · HSBC HK':'USDT-TRC20',amt:+w.amount,fee:+w.fee,dest:w.method==='BANK'?w.address:shortAddr(w.address),st:w.status==='completed'?'success':w.status,time:new Date(w.created_at)});

async function liveEnter(user){
 const {data:p,error}=await sb.from('profiles').select('*').eq('id',user.id).single();
 if(error||!p){toast(t('netErr'),1);await sb.auth.signOut();return false}
 freshState(p.email);S.user=p.email;
 try{const st=JSON.parse(JSON.stringify(p.app_state||{}),revive);PK.forEach(k=>{if(st[k]!=null)S[k]=st[k]});if(st.prof)Object.assign(S.prof,st.prof)}catch(e){}
 if(p.name)S.prof.name=p.name;
 LV={id:p.id,srv:+p.balance,busy:false,saved:null,depSt:{},flags:{},first:true};S.bal=+p.balance;S.kyc=KYCN[p.kyc]||1;
 await pull();LV.saved=snap();liveSub();S.sec.tfa=!!(await myFactor());sb.from('profiles').update({last_seen:new Date().toISOString()}).eq('id',p.id).then(()=>{});
 return true}

async function pull(){if(!LV)return;const uid=LV.id,first=LV.first;
 const [p,d,w,b,tk]=await Promise.all([
  sb.from('profiles').select('balance,kyc,status,card_flags').eq('id',uid).single(),
  sb.from('deposits').select('*').eq('user_id',uid).order('id',{ascending:false}).limit(300),
  sb.from('withdrawals').select('*').eq('user_id',uid).order('id',{ascending:false}).limit(300),
  sb.from('announcements').select('*').order('id',{ascending:false}).limit(60),
  sb.from('tickets').select('*').eq('user_id',uid).order('id',{ascending:false}).limit(100)]);
 if(!LV||LV.id!==uid)return;
 const before=JSON.stringify([S.bal,S.kyc,S.dep.map(x=>x.st),S.wd.map(x=>x.st),S.cards.map(c=>c.status),LTK.map(o=>o.status+o.msgs.length),LBC.length]);
 if(p.data){const pr=p.data;
  if(!LV.busy){const nb=+pr.balance;if(nb!==LV.srv){S.bal=r2(S.bal+nb-LV.srv);LV.srv=nb}}
  const k=KYCN[pr.kyc]||1;if(!first&&k!==S.kyc&&pr.kyc!=='pending'){S.rem.unshift({k:pr.kyc==='verified'?'r_kycOk':'r_kycNo',ty:pr.kyc==='verified'?'ok':'bad',time:new Date(),r:false});toast(t(pr.kyc==='verified'?'r_kycOk':'r_kycNo'),pr.kyc!=='verified')}S.kyc=k;
  const fl=pr.card_flags||{};for(const id in fl){const c=S.cards.find(x=>x.id===id);if(c&&LV.flags[id]!==fl[id]){if(!first||c.status!==fl[id]){if(!first)toast(t(fl[id]==='frozen'?'r_cfz':fl[id]==='cancelled'?'r_ctm':'r_cuf',{c:c.num.slice(-4)}),fl[id]!=='active');c.status=fl[id]}}}LV.flags=fl}
 if(d.data){S.dep=d.data.map(mapDep);
  d.data.forEach(x=>{const prev=LV.depSt[x.id];if(x.status==='completed'&&!S.wtx.some(z=>z.ref==='DP'+x.id)){const rv=r2(x.amount-x.fee);wlog('w_deposit',rv,'DP'+x.id);if(!first||prev==='pending'){S.rem.unshift({k:'r_dep',p:{a:money(rv)},ty:'ok',time:new Date(),r:false});toast(t('depDone')+' · '+money(rv))}}
   if(x.status==='rejected'&&prev==='pending'){S.rem.unshift({k:'r_depNo',p:{a:money(x.amount)},ty:'bad',time:new Date(),r:false});toast(t('r_depNo',{a:money(x.amount)}),1)}LV.depSt[x.id]=x.status})}
 if(w.data){S.wd=w.data.map(mapWd);
  LV.wdSt=LV.wdSt||{};w.data.forEach(x=>{if(x.status==='completed'&&LV.wdSt[x.id]==='pending'){S.rem.unshift({k:'r_wdOk',p:{a:money(x.amount)},ty:'ok',time:new Date(),r:false});toast(t('r_wdOk',{a:money(x.amount)}))}LV.wdSt[x.id]=x.status;if(x.status==='rejected'&&!S.wtx.some(z=>z.ref==='WD'+x.id&&z.k==='w_refund')){wlog('w_refund',+x.amount,'WD'+x.id);if(!first){S.rem.unshift({k:'r_wdNo',p:{a:money(x.amount)},ty:'bad',time:new Date(),r:false});toast(t('r_wdNo',{a:money(x.amount)}),1)}}})}
 if(b.data){LBC=b.data.map(x=>({id:'B'+x.id,title:x.title,body:x.body,au:x.audience,ch:x.channel,time:+new Date(x.created_at)}));syncBC(!first)}
 if(tk.data){const ids=tk.data.map(x=>x.id);let ms=[];if(ids.length){const r=await sb.from('ticket_messages').select('ticket_id,body,from_staff,sender_name,created_at,internal').in('ticket_id',ids).eq('internal',false).order('id').limit(3000);ms=r.data||[]}
  LTK=tk.data.map(o=>({id:'T'+o.id,dbid:o.id,email:S.user,name:S.prof.name,cat:o.category,subj:o.subject,prio:o.priority,status:o.status,time:+new Date(o.created_at),msgs:ms.filter(m=>m.ticket_id===o.id).map(m=>({f:m.from_staff?'a':'u',x:m.body,tm:+new Date(m.created_at),byName:m.from_staff?m.sender_name||'':''}))})).filter(o=>o.msgs.length);
  tkNotify()}
 LV.first=false;
 const after=JSON.stringify([S.bal,S.kyc,S.dep.map(x=>x.st),S.wd.map(x=>x.st),S.cards.map(c=>c.status),LTK.map(o=>o.status+o.msgs.length),LBC.length]);
 if(!first&&after!==before&&S.user){const ae=document.activeElement,typing=ae&&$('#main')?.contains(ae)&&/INPUT|TEXTAREA|SELECT/.test(ae.tagName);if(!typing)render()}}

function tkNotify(){myTK().forEach(o=>{const adm=o.msgs.filter(m=>m.f==='a').length,key='a_'+o.id;if(tkSeen[key]==null){tkSeen[key]=adm;return}
 if(adm>tkSeen[key]){tkSeen[key]=adm;S.rem.unshift({k:'r_tk',p:{s:o.subj},ty:'acc',time:new Date(),r:false});toast(t('r_tk',{s:o.subj}))}});
 if(!$('#modal').hidden&&tkView&&tkView!=='new'){const tx=$('[data-form=tkrep] textarea')?.value;supModal(tkView);const a=$('[data-form=tkrep] textarea');if(a&&tx)a.value=tx}}

let pullT=null;const soon=()=>{clearTimeout(pullT);pullT=setTimeout(()=>pull().catch(()=>{}),350)};
function liveSub(){const uid=LV.id;try{sb.channel('me-'+uid)
 .on('postgres_changes',{event:'*',schema:'public',table:'profiles',filter:'id=eq.'+uid},soon)
 .on('postgres_changes',{event:'*',schema:'public',table:'deposits',filter:'user_id=eq.'+uid},soon)
 .on('postgres_changes',{event:'*',schema:'public',table:'withdrawals',filter:'user_id=eq.'+uid},soon)
 .on('postgres_changes',{event:'*',schema:'public',table:'tickets',filter:'user_id=eq.'+uid},soon)
 .on('postgres_changes',{event:'INSERT',schema:'public',table:'ticket_messages'},soon)
 .on('postgres_changes',{event:'INSERT',schema:'public',table:'announcements'},soon)
 .subscribe()}catch(e){}}
setInterval(()=>{if(LV)pull().catch(()=>{})},20000);

/* keep the server in step: saved app data, and money moved between wallet and cards */
async function liveSave(){if(!LV||LV.busy)return;const s=snap();
 if(s!==LV.saved){LV.saved=s;sb.from('profiles').update({app_state:JSON.parse(s),name:S.prof.name}).eq('id',LV.id).then(({error})=>{if(error)LV.saved=null})}
 const d=r2(S.bal-LV.srv);if(!d)return;LV.busy=true;LV.srv=r2(LV.srv+d);
 const {data,error}=await sb.rpc('card_transfer',{delta:d});
 if(error){S.bal=r2(S.bal-d);LV.srv=r2(LV.srv-d);toast(sbErr(error),1);LV.busy=false;render();return}
 const nb=+data;if(nb!==LV.srv){S.bal=r2(S.bal+nb-LV.srv);LV.srv=nb}LV.busy=false}
setInterval(()=>{liveSave().catch(()=>{if(LV)LV.busy=false})},1500);
window.addEventListener('pagehide',()=>{if(LV&&!LV.busy)liveSave()});
async function money1(fn){LV.busy=true;try{return await fn()}finally{LV.busy=false;soon()}}

/* sign in / register against Supabase */
async function authSubmit(){const em=$('#a-email').value.trim().toLowerCase();if(!sb||em===DEMO.e)return authLocal();if(authBusy)return;
 const pw=$('#a-pwd').value,er=$('#a-err');er.textContent='';
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em))return er.textContent=t('errEmail');if(mode==='reg'?!pwOk(pw):pw.length<8)return er.textContent=t(mode==='reg'?'errWeak':'errPwd');
 const lk=Math.min(+store.get('lk')||0,Date.now()+20000);if(mode!=='reg'&&Date.now()<lk)return er.textContent=t('errLock',{s:Math.ceil((lk-Date.now())/1000)});
 if(mode==='reg'&&SETX.reg===false)return er.textContent=t('regClosed');
 if(mode==='reg'){if($('#a-pwd2').value!==pw)return er.textContent=t('errMatch');if(!$('#a-agree').checked)return er.textContent=t('errAgree')}
 const btn=$('#aform .btn.pri');authBusy=true;btn.disabled=true;let res;
 try{res=mode==='reg'?await sb.auth.signUp({email:em,password:pw,options:{data:{name:em.split('@')[0]}}}):await sb.auth.signInWithPassword({email:em,password:pw})}
 catch(e){res={error:e}}finally{authBusy=false;btn.disabled=false}
 if(res.error){const m=String(res.error.message||'');
  if(/registered|exists/i.test(m))return er.textContent=t('errTaken');
  if(mode==='reg'&&/database error|closed/i.test(m))return er.textContent=t('regClosed');
  if(/confirm/i.test(m))return er.textContent=t('errConfirm');
  if(/fetch|network/i.test(m))return er.textContent=t('netErr');
  if(mode!=='reg'){const n=(+store.get('fails')||0)+1;store.set('fails',n);if(n>=5){const w=20;store.set('lk',Date.now()+w*1000);store.set('fails',0);er.textContent=t('errLock',{s:w})}else er.textContent=t('errLogin');$('#a-pwd').value='';return}
  return er.textContent=m}
 if(mode==='reg'&&!res.data.session)return er.textContent=t('errConfirm');
 store.set('fails',0);if(mode!=='reg'){if($('#a-rem').checked)store.set('email',em);else store.set('email','')}
 const user=res.data.user||res.data.session.user;
 if(!(await mfaGate())){await sb.auth.signOut();return er.textContent=t('tfaWrong')}
 (SETX.capt===false?cb=>cb():captcha)(async()=>{if(await liveEnter(user)){sb.rpc('log_login',{ua:navigator.userAgent}).then(()=>{});if(!location.hash)location.hash='overview';render()}})}

/* live versions of money, KYC, password and support actions */
{const _dep=F.dep,_wd=F.wd,_kyc=F.kyc,_pwd=F.pwd,_tknew=F.tknew,_tkrep=F.tkrep,_wdc=A.wdc,_logout=A.logout;
 F.dep=f=>{if(!LV)return _dep(f);const a=amt(f.a.value);if(!a)return ferr(f,'needAmt',t('needAmt'));if(a<WALLET.min_deposit)return ferr(f,'minDepErr',t('minDepErr',{n:WALLET.min_deposit}));
  const man=!!f.dataset.man,net=f.dataset.net;if(man&&f.tx.value.trim().length<8)return ferr(f,'needTx',t('needTx'));
  const b=f.querySelector('button.pri,button:not([type=button])');if(b)b.disabled=true;
  sb.from('deposits').insert({network:net,manual:man,amount:a,txid:man?f.tx.value.trim().slice(0,120):null}).select().single().then(({data,error})=>{if(b)b.disabled=false;if(error)return toast(sbErr(error),1);
   S.dep.unshift(mapDep(data));LV.depSt[data.id]=data.status;closeModal();toast(t(man?'manualOk':'depPendingLive'));go('deposits')})};
 F.wd=f=>{if(!LV)return _wd(f);const a=amt(f.a.value),bk=f.m.value.startsWith('Bank'),wc=WALLET.withdraw[bk?'bank':'usdt'];
  if(!a)return ferr(f,'needAmt',t('needAmt'));if(a<wc.min)return ferr(f,'minWdErr',t('minWdErr',{n:bk?money(wc.min):wc.min+' USDT'}));if(!bk&&f.d.value.trim().length<10)return ferr(f,'needAddr',t('needAddr'));if(a>S.bal)return ferr(f,'insuff',t('insuff'));
  const addr=bk?'HSBC HK ••4471':f.d.value.trim();
  money1(async()=>{const {data,error}=await sb.rpc('request_withdrawal',{m:bk?'BANK':'USDT-TRC20',addr,amt:a});if(error)return toast(sbErr(error),1);
   S.bal=r2(S.bal-a);LV.srv=r2(LV.srv-a);S.wd.unshift({id:'WD'+data,dbid:data,m:f.m.value,amt:a,fee:wc.fee,dest:bk?addr:shortAddr(addr),st:'pending',time:new Date()});wlog('w_withdraw',-a,'WD'+data);closeModal();toast(t('wdOk'));render()})};
 A.wdc=el=>{if(!LV)return _wdc(el);const w=S.wd.find(x=>x.id===el.dataset.id);if(!w||w.st!=='pending')return;
  money1(async()=>{const {error}=await sb.rpc('cancel_withdrawal',{wd_id:w.dbid});if(error)return toast(sbErr(error),1);w.st='cancelled';S.bal=r2(S.bal+w.amt);LV.srv=r2(LV.srv+w.amt);wlog('w_refund',w.amt,w.id);toast(t('wdCancelled'));render()})};
 F.kyc=f=>{if(!LV)return _kyc(f);sb.rpc('submit_kyc').then(({error})=>{if(error)return toast(sbErr(error),1);S.kyc=2;S.rem.unshift({k:'r_kyc',ty:'acc',time:new Date(),r:true});toast(t('kycSub'));render()})};
 F.pwd=async f=>{if(!LV)return _pwd(f);if(!f.a.value)return ferr(f,'needCur',t('needCur'));if(!pwOk(f.b.value))return ferr(f,'errWeak',t('errWeak'));if(f.b.value!==f.c.value)return ferr(f,'errMatch',t('errMatch'));if(f.b.value===f.a.value)return ferr(f,'samePwd',t('samePwd'));
  const chk=await sb.auth.signInWithPassword({email:S.user,password:f.a.value});if(chk.error)return ferr(f,'wrongPw2',t('wrongPw2'));
  const {error}=await sb.auth.updateUser({password:f.b.value});if(error)return toast(sbErr(error),1);f.reset();updPwm(f.b);toast(t('pwdChanged'))};
 F.tknew=f=>{if(!LV)return _tknew(f);const c=f.c.value,sj=f.s.value.trim(),m=f.m.value.trim();if(!sj)return ferr(f,'needSubj',t('reqF'));if(!m)return ferr(f,'needMsg',t('reqF'));
  (async()=>{const r=await sb.from('tickets').insert({category:c,subject:sj.slice(0,120)}).select().single();if(r.error)return toast(sbErr(r.error),1);
   const r2_=await sb.from('ticket_messages').insert({ticket_id:r.data.id,body:m});if(r2_.error)return toast(sbErr(r2_.error),1);
   LTK.unshift({id:'T'+r.data.id,dbid:r.data.id,email:S.user,name:S.prof.name,cat:c,subj:sj,prio:'med',status:'open',time:Date.now(),msgs:[{f:'u',x:m,tm:Date.now()}]});tkSeen['a_T'+r.data.id]=0;toast(t('tkSentOk'));supModal('T'+r.data.id)})()};
 F.tkrep=f=>{if(!LV)return _tkrep(f);const m=f.m.value.trim();if(!m)return ferr(f,'needMsg',t('reqF'));const o=LTK.find(x=>x.id===f.dataset.id);if(!o)return;
  sb.from('ticket_messages').insert({ticket_id:o.dbid,body:m}).then(({error})=>{if(error)return toast(sbErr(error),1);o.msgs.push({f:'u',x:m,tm:Date.now()});o.status='open';supModal(o.id)})};
 A.logout=async el=>{if(LV){await liveSave().catch(()=>{});LV=null;try{await sb.auth.signOut()}catch(e){}}_logout(el)};
}

/* reopen a saved session */
if(sb)sb.auth.getSession().then(async({data})=>{const u=data&&data.session&&data.session.user;if(!u||S.user)return;if(!(await mfaGate())){await sb.auth.signOut();return}if(await liveEnter(u)){if(!location.hash)location.hash='overview';render()}}).catch(()=>{});

/* ---------- platform settings from the server (fees, limits, maintenance, registration) ---------- */
function applySettings(d){if(!d)return;SETX=d;
 WALLET.min_deposit=+d.min_dep||WALLET.min_deposit;
 WALLET.withdraw.usdt.min=d.min_wd??WALLET.withdraw.usdt.min;WALLET.withdraw.usdt.fee=d.wd_fee??WALLET.withdraw.usdt.fee;
 WALLET.withdraw.bank.min=d.bank_min_wd??WALLET.withdraw.bank.min;WALLET.withdraw.bank.fee=d.bank_wd_fee??WALLET.withdraw.bank.fee;
 let bar=document.getElementById('maintbar');
 if(d.maint){if(!bar){bar=document.createElement('div');bar.id='maintbar';bar.setAttribute('role','status');bar.style.cssText='position:fixed;left:0;right:0;top:0;z-index:9999;background:#b45309;color:#fff;font:600 13px/1.4 system-ui,sans-serif;padding:8px 14px;text-align:center';document.body.append(bar)}bar.textContent='⚠ '+t('maintBar')}else if(bar)bar.remove()}
async function loadSettings(){try{const {data}=await sb.from('app_settings').select('data').eq('id',1).single();if(data)applySettings(data.data)}catch(e){}}
if(sb){loadSettings();try{sb.channel('settings').on('postgres_changes',{event:'*',schema:'public',table:'app_settings'},p=>{applySettings(p.new&&p.new.data);if(S.user)render()}).subscribe()}catch(e){}}
{const _order=F.order;F.order=f=>{if(LV&&SETX.kyc_req&&S.kyc<3){toast(t('kycReqT'),1);return}return _order(f)}}
{const _wd2=F.wd;F.wd=f=>{if(LV&&SETX.maint)return toast(t('maintBar'),1);return _wd2(f)}}
{const _dep2=F.dep;F.dep=f=>{if(LV&&SETX.maint)return toast(t('maintBar'),1);return _dep2(f)}}

/* ---------- identity verification with real document upload ---------- */
{const _kyc2=F.kyc;F.kyc=async f=>{if(!LV)return _kyc2(f);
 const name=f.n.value.trim(),no=f.no.value.trim(),fr=f.f.files[0],bk=f.bk&&f.bk.files[0],sf=f.sf&&f.sf.files[0];
 if(!name||!no||!fr||!sf)return toast(t('kycNeed'),1);
 if([fr,bk,sf].some(x=>x&&x.size>6*1024*1024))return toast(t('kycBig'),1);
 const btn=f.querySelector('button.pri');btn.disabled=true;const old=btn.textContent;btn.textContent=t('kycUp');
 try{const files={};const ts=Date.now();
  for(const [k,file] of [['front',fr],['back',bk],['selfie',sf]]){if(!file)continue;const ext=(file.name.split('.').pop()||'jpg').toLowerCase().replace(/[^a-z0-9]/g,'').slice(0,5)||'jpg';
   const path=`${LV.id}/${ts}-${k}.${ext}`;const {error}=await sb.storage.from('kyc').upload(path,file,{upsert:true,contentType:file.type||undefined});if(error)throw error;files[k]=path}
  const {error}=await sb.rpc('submit_kyc',{doc:{type:f.d.value,name,number:no,dob:f.b.value||null,country:f.c.value,files}});if(error)throw error;
  S.kyc=2;S.rem.unshift({k:'r_kyc',ty:'acc',time:new Date(),r:true});toast(t('kycSub'));render()}
 catch(e){toast(sbErr(e),1)}finally{btn.disabled=false;btn.textContent=old}}}

/* ---------- forgot password: email link → set a new password ---------- */
{const _reset=F.reset;F.reset=async f=>{const em=(f.e.value||'').trim().toLowerCase();if(!sb||em===DEMO.e)return _reset(f);
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em))return toast(t('errEmail'),1);
 const b=f.querySelector('button');b.disabled=true;const {error}=await sb.auth.resetPasswordForEmail(em,{redirectTo:location.origin+location.pathname});b.disabled=false;
 if(error&&!/not found|user/i.test(error.message))return toast(sbErr(error),1);closeModal();toast(t('resetSent'))}}
function newPwModal(){modal(t('newPwT'),`<form class="g" data-form="newpw" novalidate><label class="f">${t('newPwd')}<input class="in" type="password" name="b" autocomplete="new-password" data-pwm></label>${PWM()}<label class="f">${t('confirmPwd')}<input class="in" type="password" name="c" autocomplete="new-password"></label><button class="btn pri">${t('save')}</button></form>`)}
F.newpw=async f=>{if(!pwOk(f.b.value))return ferr(f,'errWeak',t('errWeak'));if(f.b.value!==f.c.value)return ferr(f,'errMatch',t('errMatch'));
 const {data,error}=await sb.auth.updateUser({password:f.b.value});if(error)return toast(sbErr(error),1);closeModal();toast(t('newPwOk'));
 if(!S.user&&data.user&&await liveEnter(data.user)){location.hash='overview';render()}};
if(sb)sb.auth.onAuthStateChange(ev=>{if(ev==='PASSWORD_RECOVERY')setTimeout(newPwModal,300)});

/* ---------- BIN catalogue from admin settings (enable/disable, fees, new BINs) ---------- */
const ALLB=BINS0.slice();
function applyBins(bins){if(!bins||typeof bins!=='object')return;
 for(const k in bins){const o=bins[k]||{};let b=ALLB.find(x=>x.bin===k);
  if(!b){if(!o.net||!o.type)continue;b=Object.assign({bin:k,net:o.net,type:o.type,cur:o.cur||'USD',reg:o.reg||'US',open:+o.open||0,top:+o.top||0,tx:.25,fx:1,tag:'new',pl:[0,1,2,3,4,5,6,7,8],stock:100},CFG_DEF,{spending_limit:{...CFG_DEF.spending_limit}});ALLB.push(b)}
  if(o.open!=null)b.open=+o.open;if(o.top!=null)b.top=+o.top;if(o.month!=null)b.monthly_fee=+o.month;b.off=o.on===false}
 BINS.length=0;ALLB.filter(b=>!b.off).forEach(b=>BINS.push(b))}
{const _as=applySettings;applySettings=d=>{_as(d);if(d)applyBins(d.bins)}}

/* ---------- real two-step verification (authenticator app) for customers ---------- */
async function myFactor(){try{const {data}=await sb.auth.mfa.listFactors();return (data&&data.totp||[]).find(f=>f.status==='verified')||null}catch(e){return null}}
let mfaWait=null,enrollId=null;
const qrSrc=q=>{q=String(q||'');const i=q.indexOf('<svg');return i>=0?'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(q.slice(i)):q};
async function mfaGate(){let al;try{al=(await sb.auth.mfa.getAuthenticatorAssuranceLevel()).data}catch(e){return true}
 if(!al||al.nextLevel!=='aal2'||al.currentLevel==='aal2')return true;
 return new Promise(res=>{mfaWait=res;modal(t('tfaCode'),`<form class="g" data-form="mfacode" novalidate><p class="sm mute">${t('tfaAskC')}</p><input class="in mono" name="code" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="000000" style="font-size:22px;letter-spacing:.3em;text-align:center"><p class="sm" id="tfaErr" style="color:var(--bad)" role="alert"></p><button class="btn pri">${t('confirm')}</button></form>`);
  setTimeout(()=>$('[data-form=mfacode] [name=code]')?.focus(),60);
  $('#modal [data-act=close]')?.addEventListener('click',()=>{if(mfaWait){mfaWait(false);mfaWait=null}},{once:true})})}
F.mfacode=async f=>{const code=f.code.value.replace(/\D/g,''),fa=await myFactor();if(!fa||code.length!==6)return $('#tfaErr').textContent=t('tfaBadCode');
 const {error}=await sb.auth.mfa.challengeAndVerify({factorId:fa.id,code});if(error)return $('#tfaErr').textContent=t('tfaWrong');closeModal();if(mfaWait){mfaWait(true);mfaWait=null}};
{const _tm=tfaModal;tfaModal=async on=>{if(!LV)return _tm(on);
 if(on){try{const {data}=await sb.auth.mfa.listFactors();for(const f of (data&&data.all||[]))if(f.status!=='verified')await sb.auth.mfa.unenroll({factorId:f.id})}catch(e){}
  const {data,error}=await sb.auth.mfa.enroll({factorType:'totp',friendlyName:'Woopay '+new Date().toISOString().slice(0,16)});if(error)return toast(sbErr(error),1);enrollId=data.id;
  modal(t('tfaOnT'),`<form class="g" data-form="tfa" data-on="1" novalidate><p class="sm mute">${t('tfaOnP')}</p><div style="display:grid;place-items:center"><img src="${qrSrc(data.totp.qr_code)}" alt="QR" width="180" height="180" style="background:#fff;border-radius:12px;padding:8px"></div><div class="addr"><code>${esc(data.totp.secret)}</code><button type="button" class="btn s ghost" data-act="cp" data-v="${esc(data.totp.secret)}" aria-label="${t('copy')}">${I('copy')}</button></div><label class="f">${t('tfaCode')}<input class="in mono" name="code" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="000000" required></label><p class="sm" id="tfaErr" style="color:var(--bad)" role="alert"></p><button class="btn pri">${t('tfaOnB')}</button></form>`)}
 else modal(t('tfaOffT'),`<form class="g" data-form="tfa" novalidate><p class="sm mute">${t('tfaOffC')}</p><label class="f">${t('tfaCode')}<input class="in mono" name="code" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="000000" required></label><p class="sm" id="tfaErr" style="color:var(--bad)" role="alert"></p><button class="btn danger">${t('tfaOffB')}</button></form>`)}}
{const _tfa=F.tfa;F.tfa=async f=>{if(!LV)return _tfa(f);const on=!!f.dataset.on,code=f.code.value.replace(/\D/g,''),er=$('#tfaErr');er.textContent='';if(code.length!==6)return er.textContent=t('tfaBadCode');
 if(on){const {error}=await sb.auth.mfa.challengeAndVerify({factorId:enrollId,code});if(error)return er.textContent=t('tfaWrong');S.sec.tfa=true;closeModal();toast(t('tfaOnOk'));render();return}
 const fa=await myFactor();if(!fa){S.sec.tfa=false;closeModal();return render()}
 const v=await sb.auth.mfa.challengeAndVerify({factorId:fa.id,code});if(v.error)return er.textContent=t('tfaWrong');
 const {error}=await sb.auth.mfa.unenroll({factorId:fa.id});if(error)return er.textContent=sbErr(error);await sb.auth.refreshSession().catch(()=>{});S.sec.tfa=false;closeModal();toast(t('tfaOffOk'));render()}}
