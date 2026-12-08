/* ---------- company details & public pages (About, Security, Fees, Status, API, legal) ---------- */
/* Fill these in with the details on your official company documents. Anything left empty is simply not shown. */
const ORG={
 legal:'WOOPAY GLOBAL FINTECH LIMITED',        // exact company name on the Certificate of Incorporation, e.g. "XYZ Technology Limited"
 brn:'76482910-000-05-25-8',          // Business Registration Number (BRN)
 cr:'',           // Company (CR) number
 addr:"Unit 1603, 16/F, The L. Plaza, 367-375 Queen's Road Central, Sheung Wan, Hong Kong",         // registered office address
 since:2026,      // year of operation shown in © line
 support:'compliance@woopay.global',      // support email, e.g. support@woopay.shop (only once the mailbox exists)
 business:'',     // business email, e.g. business@woopay.shop
 tg:'',           // official Telegram channel username, without @
 tgSupport:[],    // official Telegram support usernames, without @
 issuer:'',       // card-issuing partner name, once contracted
 hours:''         // support hours, e.g. "24/7" (only if the team really covers it)
};
const PUB=['about','security','fees','status','api-docs','terms','privacy','aml','refund'];
const PUBN={about:['About Us','О компании','关于我们'],security:['Security & Compliance','Безопасность','安全与合规'],fees:['Fee Schedule','Тарифы','费率表'],status:['System Status','Статус системы','系统状态'],'api-docs':['API Docs','API','API 文档'],terms:['Terms of Service','Условия использования','服务条款'],privacy:['Privacy Policy','Политика конфиденциальности','隐私政策'],refund:['Refund & Dispute Policy','Возвраты и споры','退款与争议政策'],aml:['AML & CFT Policy','Политика AML/CFT','反洗钱与反恐融资政策']};
const pn=k=>PUBN[k][LI()];
const LI=()=>({en:0,ru:1,zh:2})[L]??0;
const tx3=(en,ru,zh)=>[en,ru,zh][LI()];
const coName=()=>ORG.legal||'Woopay';
const nets=()=>[...new Set(BINS.map(b=>b.net))],curs=()=>[...new Set(BINS.map(b=>b.cur))];

/* live metrics strip (all numbers come from the running system) */
let STAT=null,statBusy=false;
async function statusCheck(){if(statBusy)return STAT;statBusy=true;const out={web:{ok:true},at:new Date()};
 try{if(!sb){out.api={ok:null};out.auth={ok:null}}else{
  let a=performance.now();try{const {error}=await sb.from('app_settings').select('id').eq('id',1).single();out.api={ok:!error,ms:Math.round(performance.now()-a)}}catch(e){out.api={ok:false}}
  a=performance.now();try{const r=await fetch(SB_URL+'/auth/v1/health',{headers:{apikey:SB_KEY}});out.auth={ok:r.ok,ms:Math.round(performance.now()-a)}}catch(e){out.auth={ok:false}}}
  out.maint=!!SETX.maint;STAT=out}finally{statBusy=false}
 const s=$('#mstat');if(s)s.outerHTML=statChip();if(location.hash==='#status')render();return STAT}
const statState=()=>!STAT?'chk':STAT.maint?'maint':(STAT.api.ok===false||STAT.auth.ok===false)?'down':'ok';
const statChip=()=>{const st=statState();return `<a id="mstat" class="mstat ${st}" href="#status"><i></i>${tx3({ok:'All systems operational',maint:'Scheduled maintenance',down:'Service disruption',chk:'Checking status…'}[st],{ok:'Все системы работают',maint:'Плановые работы',down:'Сбой сервиса',chk:'Проверка…'}[st],{ok:'系统运行正常',maint:'计划维护中',down:'服务异常',chk:'正在检测…'}[st])}</a>`};
function metricsStrip(){if(!STAT)setTimeout(statusCheck,50);
 return `<div class="mstrip">${[[BINS.length+'',tx3('Active BINs','Активных BIN','在售 BIN')],[nets().map(n=>n==='Mastercard'?'MC':n).join(' · '),tx3('Card networks','Платёжные сети','卡组织')],[curs().join(' · '),tx3('Card currencies','Валюты карт','卡币种')],[tx3('Instant','Мгновенно','即时'),tx3('Card issuing','Выпуск карты','开卡速度')],[ORG.hours||tx3('Live chat','Чат','在线客服'),tx3('Support','Поддержка','客服支持')]].map(([b,s])=>`<div><b>${esc(b)}</b><span>${s}</span></div>`).join('')}</div>${statChip()}`}

/* trust badges — only show what is true. Certificates (PCI-DSS, ISO 27001) appear only when you add the certificate link. */
const TRUSTB=[
 {ic:'lock',n:['TLS encrypted connections','Шифрование TLS','TLS 加密传输'],on:true},
 {ic:'user',n:['KYC identity verification','Проверка личности KYC','KYC 身份认证'],on:true},
 {ic:'key',n:['Two-step verification (2FA)','Двухэтапная проверка (2FA)','两步验证 (2FA)'],on:true},
 {ic:'shield',n:['AML screening & staff audit log','AML-контроль и журнал действий','反洗钱审查与操作审计'],on:true},
 {ic:'card',n:['PCI-DSS Level 1','PCI-DSS Level 1','PCI-DSS Level 1'],proof:''},   // link to the attestation of compliance
 {ic:'check',n:['ISO/IEC 27001','ISO/IEC 27001','ISO/IEC 27001'],proof:''}        // link to the certificate
];
const trustBar=()=>{const b=TRUSTB.filter(x=>x.on||x.proof);return `<div class="tbadges">${b.map(x=>{const inner=`<i>${I(x.ic)}</i><span>${x.n[LI()]}</span>`;return x.proof?`<a class="tb" href="${esc(x.proof)}" target="_blank" rel="noopener">${inner}</a>`:`<div class="tb">${inner}</div>`}).join('')}</div>`};

/* corporate footer */
function corpFooter(dark){const y=new Date().getFullYear(),yr=ORG.since&&ORG.since<y?`${ORG.since}–${y}`:y;const lk=k=>`<a href="#${k}">${pn(k)}</a>`;
 const info=[`<b>WOOPAY GLOBAL FINTECH LIMITED</b>`,'Unit 1603, 16/F, The L. Plaza, 367-375 Queen&#39;s Road Central, Sheung Wan, Hong Kong',`BRN: 76482910-000-05-25-8`].join('<br>');
 return `<footer class="cfoot ${dark?'dk':''}">${trustBar()}<div class="cf-in"><div class="cf-col cf-brand"><span class="cf-logo">${LOGO()}<b>Woopay</b></span>${info?`<p>${info}</p>`:`<p>${tx3('Virtual cards for advertising, subscriptions and online payments.','Виртуальные карты для рекламы, подписок и онлайн-платежей.','用于广告投放、订阅与线上支付的虚拟卡。')}</p>`}</div>
 <div class="cf-col"><h4>${tx3('Company','Компания','公司')}</h4>${lk('about')}${lk('security')}${lk('status')}</div>
 <div class="cf-col"><h4>${tx3('Product','Продукт','产品')}</h4>${lk('fees')}${lk('api-docs')}<a href="mailto:compliance@woopay.global">compliance@woopay.global</a>${ORG.tg?`<a href="https://t.me/${esc(ORG.tg)}" target="_blank" rel="noopener">Telegram @${esc(ORG.tg)}</a>`:''}</div>
 <div class="cf-col"><h4>${tx3('Legal','Правовая информация','法律')}</h4>${lk('terms')}${lk('privacy')}${lk('aml')}${lk('refund')}</div></div>
 <div class="cf-legal"><p>${tx3('Woopay is a financial technology platform, not a bank, and does not take deposits.','Woopay — финтех-платформа, а не банк, и не принимает вклады.','Woopay 是金融科技平台，并非银行，不吸收存款。')}${ORG.issuer?' '+tx3(`Virtual cards are issued by ${esc(ORG.issuer)}.`,`Виртуальные карты выпускает ${esc(ORG.issuer)}.`,`虚拟卡由 ${esc(ORG.issuer)} 发行。`):''} ${tx3('Card networks and trademarks belong to their respective owners.','Названия платёжных систем принадлежат их владельцам.','卡组织名称及商标归其各自所有者。')}</p><p>© 2026 WOOPAY GLOBAL FINTECH LIMITED. All rights reserved.</p></div></footer>`}

/* public page shell */
function renderPub(r){$('#app').hidden=true;$('#auth').hidden=true;$('#auth').innerHTML='';try{stopOrb()}catch(e){}
 let p=$('#pub');if(!p){document.body.insertAdjacentHTML('beforeend','<div id="pub"></div>');p=$('#pub')}p.hidden=false;
 document.title='Woopay · '+pn(r);
 p.innerHTML=`<header class="pub-h"><a class="pub-logo" href="#">${LOGO()}<b>Woopay</b></a><nav class="pub-nav">${['about','security','fees','status','api-docs'].map(k=>`<a href="#${k}" class="${k===r?'on':''}">${pn(k)}</a>`).join('')}</nav><div class="pub-a"><select class="in" data-act-change="lang" aria-label="Language" style="width:auto;min-height:40px">${opts([['en','EN'],['ru','RU'],['zh','中文']],L)}</select><a class="btn pri" href="${S.user?'#overview':'#'}">${S.user?tx3('Dashboard','Кабинет','控制台'):tx3('Sign in','Войти','登录')}</a></div></header>
 <main class="pub-m"><h1>${pn(r)}</h1>${PUBV[r]()}</main>${corpFooter(false)}`;
 if(r==='status'&&!STAT)statusCheck()}

const sec=(h,body)=>`<section class="pub-s"><h2>${h}</h2>${body}</section>`;
const cards=items=>`<div class="pub-g">${items.map(([ic,h,p])=>`<div class="pub-c"><i>${I(ic)}</i><b>${h}</b><p>${p}</p></div>`).join('')}</div>`;
const PUBV={
about:()=>`<p class="pub-lead">${tx3('Woopay issues virtual Visa and Mastercard cards for teams that pay online at scale — funded with USDT, managed from one dashboard.','Woopay выпускает виртуальные карты Visa и Mastercard для команд с большим объёмом онлайн-платежей — пополнение в USDT, управление в одном кабинете.','Woopay 为大规模线上支付团队提供 Visa 与 Mastercard 虚拟卡，USDT 充值，一个后台统一管理。')}</p>`+
 sec(tx3('Who we serve','Для кого','服务对象'),cards([['coin',tx3('Media buyers','Медиабайеры','广告投手'),tx3('Separate cards per ad account and BM, with spend tracked per card.','Отдельная карта на каждый кабинет и БМ, учёт трат по карте.','每个广告账户 / BM 独立用卡，逐卡追踪消费。')],['users',tx3('Performance agencies','Агентства','效果营销代理'),tx3('Card groups, sub-accounts and limits for every client and team member.','Группы карт, субаккаунты и лимиты для клиентов и сотрудников.','为每位客户和成员设置卡组、子账户与限额。')],['card',tx3('E-commerce teams','E-commerce','跨境电商团队'),tx3('Pay suppliers, SaaS and subscriptions without sharing one company card.','Оплата сервисов и подписок без общей корпоративной карты.','支付供应商、SaaS 与订阅，无需共用一张公司卡。')]]))+
 sec(tx3('Infrastructure','Инфраструктура','基础设施'),`<ul class="pub-l"><li>${tx3(`${BINS.length} active BINs on ${nets().join(' and ')}, in ${curs().join(' and ')}.`,`${BINS.length} активных BIN в сетях ${nets().join(' и ')}, валюты ${curs().join(' и ')}.`,`${BINS.length} 个在售 BIN，覆盖 ${nets().join('、')}，币种 ${curs().join('、')}。`)}</li><li>${tx3('USDT deposits on TRC20, ERC20 and BEP20, credited after on-chain confirmation and review.','Пополнение USDT в TRC20, ERC20 и BEP20 — зачисление после подтверждения в сети.','支持 TRC20、ERC20、BEP20 的 USDT 充值，链上确认并审核后入账。')}</li><li>${tx3('Every balance change runs through audited server-side checks; staff actions are logged.','Каждое изменение баланса проходит серверную проверку, действия сотрудников логируются.','所有余额变动均经服务器端校验，员工操作全程留痕。')}</li>${ORG.issuer?`<li>${tx3('Card issuing partner','Банк-эмитент','发卡合作方')}: ${esc(ORG.issuer)}</li>`:''}</ul>`)+
 sec(tx3('Contact','Контакты','联系我们'),(()=>{const rows=[ORG.legal&&[tx3('Company','Компания','公司'),esc(ORG.legal)],ORG.addr&&[tx3('Registered office','Юридический адрес','注册地址'),esc(ORG.addr)],ORG.brn&&['BRN',esc(ORG.brn)],ORG.support&&[tx3('Support','Поддержка','客服'),`<a href="mailto:${esc(ORG.support)}">${esc(ORG.support)}</a>`],ORG.business&&[tx3('Business','Сотрудничество','商务合作'),`<a href="mailto:${esc(ORG.business)}">${esc(ORG.business)}</a>`],ORG.tg&&['Telegram',`<a href="https://t.me/${esc(ORG.tg)}" target="_blank" rel="noopener">@${esc(ORG.tg)}</a>`]].filter(Boolean);
  return (rows.length?`<dl class="pub-kv">${rows.map(([k,v])=>`<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`:'')+`<p>${tx3('Signed-in customers can reach support any time from the Support button in the dashboard.','Клиенты могут написать в поддержку через кнопку «Поддержка» в кабинете.','登录后可随时通过控制台的“客服”按钮联系我们。')}</p>`})()),
security:()=>`<p class="pub-lead">${tx3('How Woopay protects your account, your money and your data.','Как Woopay защищает аккаунт, деньги и данные.','Woopay 如何保护您的账户、资金与数据。')}</p>`+
 sec(tx3('Layers of protection','Уровни защиты','多层防护'),cards([
  ['lock',tx3('Encrypted everywhere','Шифрование','全程加密'),tx3('All traffic uses HTTPS. Passwords are never stored in plain text.','Весь трафик по HTTPS, пароли не хранятся в открытом виде.','全站 HTTPS 传输，密码从不明文存储。')],
  ['shield',tx3('Your data is yours only','Только ваши данные','数据隔离'),tx3('Database rules let each customer read only their own records.','Правила базы данных дают клиенту доступ только к своим данным.','数据库规则确保每位客户只能访问自己的数据。')],
  ['wallet',tx3('Server-checked money moves','Проверка операций','资金操作服务器校验'),tx3('Balances change only through server functions that check limits, fees and ownership.','Баланс меняется только через серверные функции с проверкой лимитов и комиссий.','余额仅能通过服务器函数变动，并校验限额、费用与归属。')],
  ['eye',tx3('Private KYC storage','Защищённые KYC-документы','KYC 资料私密存储'),tx3('Identity documents sit in private storage, visible only to you and authorised reviewers.','Документы хранятся в закрытом хранилище, доступ — только у вас и проверяющих.','身份资料存放于私有存储，仅本人与授权审核员可见。')],
  ['users',tx3('Staff 2FA & audit log','2FA сотрудников и журнал','员工 2FA 与审计日志'),tx3('Staff sign in with two-step verification, and every staff action is recorded.','Сотрудники входят с двухэтапной проверкой, каждое действие записывается.','员工登录需两步验证，所有操作均有记录。')],
  ['card',tx3('Card controls','Управление картами','卡片管控'),tx3('Freeze, unfreeze or close any card instantly and set spending limits per card.','Мгновенная заморозка, закрытие карты и лимиты по каждой карте.','可随时冻结、解冻或注销卡片，并为每张卡设置限额。')]]))+
 sec(tx3('Verify an official contact','Проверить контакт','核验官方联系方式'),`<p>${tx3('Scammers may pretend to be Woopay. Check a Telegram username or email before you trust it. Woopay staff never ask for your password, 2FA code or card details.','Мошенники могут выдавать себя за Woopay. Проверьте username или email. Сотрудники Woopay никогда не просят пароль, код 2FA или данные карты.','骗子可能冒充 Woopay，请先核验 Telegram 用户名或邮箱。Woopay 员工绝不会索要密码、2FA 验证码或卡片信息。')}</p>
 <form class="pub-v" data-form="verifyc" novalidate><input class="in" name="q" placeholder="@username / name@domain" autocomplete="off" aria-label="Telegram / email"><button class="btn pri">${tx3('Check','Проверить','核验')}</button></form><div id="vres" aria-live="polite"></div>`),
fees:()=>{const sx=SETX||{},dp=sx.dep_fee_pct??1,w=WALLET.withdraw;
 return `<p class="pub-lead">${tx3('Every fee, in one place. Card fees depend on the BIN you choose.','Все комиссии в одном месте. Тариф карты зависит от выбранного BIN.','所有费用一目了然，卡片费用取决于所选 BIN。')}</p>`+
 sec(tx3('Wallet','Кошелёк','钱包'),`<div class="scroll"><table class="ttab"><tbody>
  <tr><td>${tx3('USDT deposit fee','Комиссия за пополнение USDT','USDT 充值手续费')}</td><td class="r num">${dp}%</td></tr>
  <tr><td>${tx3('Minimum deposit','Мин. пополнение','最低充值')}</td><td class="r num">${money(WALLET.min_deposit)}</td></tr>
  <tr><td>${tx3('USDT withdrawal (TRC20)','Вывод USDT (TRC20)','USDT 提现 (TRC20)')}</td><td class="r num">${w.usdt.fee} USDT${sx.wd_fee_pct?` + ${sx.wd_fee_pct}%`:''} · min ${w.usdt.min} USDT</td></tr>
  <tr><td>${tx3('Bank withdrawal','Вывод на банк','银行提现')}</td><td class="r num">${money(w.bank.fee)} · min ${money(w.bank.min)}</td></tr></tbody></table></div>`)+
 sec(tx3('Cards by BIN','Карты по BIN','各 BIN 卡费'),`<div class="scroll"><table class="ttab"><thead><tr><th>BIN</th><th>${tx3('Type','Тип','类型')}</th><th>${tx3('Currency','Валюта','币种')}</th><th class="r">${tx3('Card fee','Выпуск','开卡费')}</th><th class="r">${tx3('Top-up','Пополнение','充值费')}</th><th class="r">${tx3('Per transaction','За операцию','单笔交易')}</th><th class="r">FX</th><th class="r">${tx3('Decline','Отказ','拒付')}</th></tr></thead><tbody>${BINS.map(b=>`<tr><td class="num"><b>${b.bin}</b> <span class="mute sm">${b.net}${b.lvl?' · '+b.lvl:''}</span></td><td>${b.type==='prepaid'?t('prepaid'):t('debit')}</td><td>${b.cur}</td><td class="r num">${money(b.open)}</td><td class="r num">${b.top}%</td><td class="r num">${money(b.tx)}</td><td class="r num">${b.fx}%</td><td class="r num">${money(b.decline_fee??0)}</td></tr>`).join('')}</tbody></table></div>`)},
status:()=>{const st=statState(),row=(n,o)=>`<tr><td>${n}</td><td class="r">${o==null?'—':`<span class="pill ${o.ok===false?'bad':o.ok?'ok':''}">${o.ok===false?tx3('Down','Недоступно','异常'):o.ok?tx3('Operational','Работает','正常'):'—'}</span>${o.ms!=null?` <span class="mute sm num">${o.ms} ms</span>`:''}`}</td></tr>`;
 return `<div class="pub-st ${st}">${statChip()}</div>`+sec(tx3('Components','Компоненты','组件'),`<div class="scroll"><table class="ttab"><tbody>${row(tx3('Web app','Веб-приложение','网页应用'),STAT&&STAT.web)}${row(tx3('API & database','API и база данных','API 与数据库'),STAT&&STAT.api)}${row(tx3('Sign-in','Авторизация','登录服务'),STAT&&STAT.auth)}<tr><td>${tx3('Deposits & withdrawals','Пополнения и выводы','充值与提现')}</td><td class="r"><span class="pill ${STAT&&STAT.maint?'warn':'ok'}">${STAT&&STAT.maint?tx3('Paused for maintenance','Приостановлено','维护暂停'):tx3('Operational','Работает','正常')}</span></td></tr></tbody></table></div>
 <p class="mute sm">${tx3('Checked live from your browser','Проверено из вашего браузера','由您的浏览器实时检测')}${STAT?' · '+fd(STAT.at):''} <button class="btn s" data-act="restat">${tx3('Check again','Проверить снова','重新检测')}</button></p>`)},
'api-docs':()=>`<p class="pub-lead">${tx3('Create and manage cards from your own systems.','Создавайте карты и управляйте ими из своих систем.','从您自己的系统创建并管理卡片。')}</p>`+
 sec(tx3('What the API covers','Возможности API','API 能力'),`<ul class="pub-l"><li>${tx3('Issue cards on any active BIN, top up and withdraw card balances','Выпуск карт на любом BIN, пополнение и вывод с карт','在任意在售 BIN 开卡，充值与转出卡余额')}</li><li>${tx3('Freeze, unfreeze and close cards; set spending limits','Заморозка, закрытие карт, лимиты','冻结、解冻、注销卡片，设置限额')}</li><li>${tx3('Read transactions and balances','Транзакции и балансы','查询交易与余额')}</li><li>${tx3('Webhooks for card and transaction events, signed with HMAC','Вебхуки о событиях с подписью HMAC','卡片与交易事件 Webhook（HMAC 签名）')}</li></ul>`)+
 sec(tx3('Getting access','Как получить доступ','开通方式'),`<p>${tx3('API keys, IP whitelisting and webhooks unlock at Tier 4 · Agency. The full reference opens in Developer → Docs after you sign in.','API-ключи, белый список IP и вебхуки открываются на уровне Tier 4 · Agency. Полная документация — в разделе Developer → Docs после входа.','API 密钥、IP 白名单与 Webhook 在 Tier 4 · Agency 解锁，登录后可在 Developer → Docs 查看完整文档。')}</p><a class="btn pri" href="${S.user?'#developer':'#'}">${S.user?tx3('Open Developer','Открыть Developer','打开 Developer'):tx3('Sign in','Войти','登录')}</a>`),
terms:()=>legal([
 ['1. About these terms',`These terms are an agreement between you and ${esc(coName())} ("Woopay", "we") for the use of the Woopay platform and virtual cards. By creating an account you accept them.`],
 ['2. Your account',`You must be at least 18, give accurate information and keep your sign-in details secret. We may ask you to verify your identity (KYC) before you use some services. One person or business may not open accounts to get around limits.`],
 ['3. Wallet and cards',`You fund your wallet in USDT. Deposits are credited after on-chain confirmation and review. Card balances, fees and limits are shown in the dashboard and on the Fee Schedule. Account tiers set how many cards you may hold and create per day.`],
 ['4. Fees',`Fees are listed on the Fee Schedule page and in the dashboard before you confirm an action. We will show changes before they apply to you.`],
 ['5. What you may not do',`Do not use Woopay for anything illegal, for fraud, for sanctioned persons or places, for gambling where it is prohibited, or to pay for prohibited goods. Do not try to break, overload or reverse-engineer the platform.`],
 ['6. Suspension and closure',`We may freeze cards or the account to protect you, us or others, for example after suspected fraud or a legal request. You may close your account at any time; remaining balances are handled as described in the Refund Policy.`],
 ['7. Liability',`Woopay is provided as is. We are not liable for losses caused by merchants, ad platforms, networks outside our control or by sharing your account. Nothing in these terms limits liability that cannot be limited by law.`],
 ['8. Changes and contact',`We may update these terms and will show the date of the latest version here. Questions: contact support from your dashboard${ORG.support?` or email ${esc(ORG.support)}`:''}.`]]),
privacy:()=>legal([
 ['1. Who we are',`${esc(coName())} operates Woopay and is responsible for your personal data.${ORG.addr?` Registered office: ${esc(ORG.addr)}.`:''}`],
 ['2. What we collect',`Account details (email, name), identity documents you submit for verification, wallet and card activity, support messages, and sign-in records (time, browser and device type).`],
 ['3. Why we use it',`To run your account and cards, verify identity, prevent fraud, meet legal duties, and answer support requests. We do not sell your personal data.`],
 ['4. Who can see it',`Only you and staff who need it for their role. Identity documents are kept in private storage and are visible only to authorised reviewers. We use trusted infrastructure providers to host the service.`],
 ['5. How long we keep it',`For as long as your account is open and afterwards only as long as the law requires.`],
 ['6. Your choices',`You can ask to see, correct or delete your data, subject to legal record-keeping duties. Contact support from your dashboard${ORG.support?` or email ${esc(ORG.support)}`:''}.`]]),
aml:()=>legal([
 ['1. Our commitment',`${esc(coName())} does not allow Woopay to be used for money laundering, terrorist financing or sanctions evasion. This policy explains the checks we run.`],
 ['2. Know your customer',`We verify the identity of customers before higher limits or certain services are available. We may ask for documents, a selfie and information about the source of funds.`],
 ['3. Screening',`We screen customers and, where relevant, wallet addresses against sanctions and risk lists. We do not serve sanctioned persons or prohibited jurisdictions.`],
 ['4. Monitoring',`Deposits, withdrawals and card activity are reviewed for unusual patterns. Large or unusual transactions may be paused while we ask for more information.`],
 ['5. Actions we may take',`We may refuse or reverse a transaction where the law allows, freeze cards or the account, and report suspicious activity to the relevant authorities. We may not be able to tell you when we do this.`],
 ['6. Records',`We keep identity and transaction records for as long as the law requires.`],
 ['7. Contact',`Questions about this policy: contact support from your dashboard${ORG.support?` or email ${esc(ORG.support)}`:''}.`]]),
refund:()=>legal([
 ['1. Deposits',`USDT sent to a wrong network or address cannot always be recovered. Contact support at once with the transaction hash. Rejected deposits are explained in your deposit history.`],
 ['2. Withdrawals',`You can cancel a withdrawal while it is pending; the amount returns to your wallet straight away. If we reject a withdrawal, the full amount is returned to your wallet.`],
 ['3. Card balances',`You can move a prepaid card balance back to your wallet at any time, minus any fee shown before you confirm. When a card is closed, its remaining balance returns to your wallet.`],
 ['4. Card fees',`Card issuing fees, transaction fees and decline fees are not refundable once charged, except where we made an error.`],
 ['5. Merchant refunds',`Refunds from merchants are credited to the card they were paid with when the merchant sends them.`],
 ['6. Disputes',`To dispute a card transaction, contact support within 30 days with the date, amount, merchant and what went wrong. We will review it, may ask the merchant or card network for information, and tell you the outcome.`],
 ['7. Complaints',`If you are unhappy with how we handled something, contact support and ask for a complaint review. We will reply in writing.`]])
};
function legal(items){return `<p class="mute sm">${tx3('Last updated','Обновлено','更新日期')}: 2026-12-08${L!=='en'?' · '+tx3('','Действует английская версия.','以英文版本为准。'):''}</p>`+items.map(([h,p])=>`<section class="pub-s"><h2>${h}</h2><p>${p}</p></section>`).join('')}

F.verifyc=f=>{const q=String(f.q.value||'').trim().toLowerCase().replace(/^@/,'').replace(/^https?:\/\/t\.me\//,'');const r=$('#vres');if(!q)return;
 const off=[ORG.tg,...(ORG.tgSupport||[]),ORG.support,ORG.business].filter(Boolean).map(x=>String(x).toLowerCase().replace(/^@/,''));
 if(!off.length){r.innerHTML=`<p class="pub-vr warn">${tx3('The official contact list is being updated. Until then, only trust support inside your Woopay dashboard.','Список официальных контактов обновляется. Пока доверяйте только поддержке в кабинете Woopay.','官方联系方式列表更新中，在此之前请只信任 Woopay 控制台内的客服。')}</p>`;return}
 r.innerHTML=off.includes(q)?`<p class="pub-vr ok">✓ <b>${esc(q)}</b> — ${tx3('this is an official Woopay contact.','официальный контакт Woopay.','是 Woopay 官方联系方式。')}</p>`:`<p class="pub-vr bad">✕ <b>${esc(q)}</b> — ${tx3('this is NOT an official Woopay contact. Do not send money, passwords or codes.','это НЕ официальный контакт Woopay. Не отправляйте деньги, пароли и коды.','不是 Woopay 官方联系方式，请勿转账或提供密码、验证码。')}</p>`};
A.restat=()=>{STAT=null;render();statusCheck()};
