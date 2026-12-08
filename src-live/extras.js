A.annok=el=>{const id=el.dataset.id,x=S.rem.find(r=>r.bc===id);if(x)x.r=true;const r=bcRead();r.add(id);store.set('bcread',JSON.stringify([...r]));render()};
{const _ord=F.order;F.order=f=>{const o=orderSum(),T=tierNow(),st=tierStats();if(o&&o.q){
  if(T.k==='locked')return toast(t('tierLockedErr',{a:money(TIERS[1].dep)}),1);
  if(st.act+o.q>T.max)return toast(t('tierMaxErr',{t:T.n,n:T.max}),1);
  if(st.today+o.q>T.day)return toast(t('tierDayErr',{t:T.n,n:T.day}),1);
  const tu=cardTopups(),add=o.b.type==='prepaid'?(+o.a||0)*o.q:0;if(S.cards.length+o.q>1&&tu+add<TOPUP_MIN)return toast(t('topupNeedErr',{a:money(TOPUP_MIN),h:money(tu),n:money(TOPUP_MIN-tu)}),1)}return _ord(f)}}
A.tiers=()=>tiersModal();
{const g=V['card-groups'],sa=V['sub-accounts'],dv=V.developer;
 V['card-groups']=()=>tierHas('groups')?g():head('card-groups')+tierLock(3,t('card-groups'));
 V['sub-accounts']=()=>tierHas('subs')?sa():head('sub-accounts')+tierLock(3,t('sub-accounts'));
 V.developer=()=>tierHas('api')?dv():head('developer')+tierLock(4,t('developer'))}
