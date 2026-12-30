const feed=require('../lib/feed.js');
const crypto=require('crypto');
const rid=n=>crypto.randomBytes(n).toString('hex');
const r2=n=>Math.round((Number(n)||0)*100)/100;
const money=n=>'$'+Number(n||0).toFixed(2);
const E=process.env;
const UAT=()=>E.PAYGLOCAL_ENV!=='prod';
const BASE=()=>UAT()?'https://api.uat.payglocal.in':'https://api.prod.payglocal.in';
const GCC=()=>UAT()?'https://gcc.uat.payglocal.in':'https://gcc.payglocal.in';
const CURS=['USD','CAD','GBP','EUR','AED'];
const A3={US:'USA',CA:'CAN'};
const NL=String.fromCharCode(92)+'n';
const pem=s=>String(s||'').split(NL).join('\n').trim();
function normPem(s){s=pem(s);const a=s.indexOf('-----BEGIN ');if(a<0)return s;const he=s.indexOf('-----',a+11);const label=s.slice(a+11,he);const endTag='-----END '+label+'-----';const z=s.indexOf(endTag,he);let raw=z<0?s.slice(he+5):s.slice(he+5,z);if(z<0){const c=raw.indexOf('-');if(c>=0)raw=raw.slice(0,c);}const body=raw.split(' ').join('').split('\n').join('').split('\r').join('').split('\t').join('');let out='';for(let i=0;i<body.length;i+=64)out+=body.slice(i,i+64)+'\n';return '-----BEGIN '+label+'-----\n'+out+endTag+'\n';}
function shape(name,kind){const raw=String(E[name]||'');if(!raw)return{present:false};const a=raw.indexOf('-----BEGIN ');const o={present:true,chars:raw.length,rawLines:raw.split('\n').length,literalBackslashN:raw.indexOf(NL)>=0,label:a<0?'none':raw.slice(a+11,raw.indexOf('-----',a+11))};const f=kind==='private'?crypto.createPrivateKey:crypto.createPublicKey;try{f(normPem(raw));o.parsesAfterCleanup=true}catch(e){o.parsesAfterCleanup=false;o.error=String(e.message).slice(0,140)}try{f(pem(raw));o.parsesAsStored=true}catch(e){o.parsesAsStored=false}return o;}
const ready=()=>!!(E.PAYGLOCAL_MID&&E.PAYGLOCAL_PRIVATE_KEY&&E.PAYGLOCAL_PRIVATE_KID&&E.PAYGLOCAL_PUBLIC_CERT&&E.PAYGLOCAL_PUBLIC_KID);
const esc=s=>String(s==null?'':s).split('&').join('&amp;').split('<').join('&lt;').split('>').join('&gt;').split("'").join('&#39;');
let JO;const jose=async()=>JO||(JO=await import('jose'));
const EXP=300000;
async function tokens(body){
const J=await jose(),MID=E.PAYGLOCAL_MID;
const jwe=await new J.CompactEncrypt(new TextEncoder().encode(JSON.stringify(body))).setProtectedHeader({'issued-by':MID,enc:'A128CBC-HS256',exp:EXP,iat:`${Date.now()}`,alg:'RSA-OAEP-256',kid:E.PAYGLOCAL_PUBLIC_KID}).encrypt(crypto.createPublicKey(normPem(E.PAYGLOCAL_PUBLIC_CERT)));
const digest={digest:crypto.createHash('sha256').update(jwe).digest('base64'),digestAlgorithm:'SHA-256',exp:EXP,iat:`${Date.now()}`};
const jws=await new J.CompactSign(new TextEncoder().encode(JSON.stringify(digest))).setProtectedHeader({alg:'RS256',kid:E.PAYGLOCAL_PRIVATE_KID,'x-gl-merchantId':MID,'issued-by':MID,'is-digested':'true','x-gl-enc':'true'}).sign(crypto.createPrivateKey(normPem(E.PAYGLOCAL_PRIVATE_KEY)));
return{jwe,jws};}
async function initiate(body){
const t=await tokens(body);
const r=await fetch(BASE()+'/gl/v1/payments/initiate/paycollect',{method:'POST',headers:{'Content-Type':'text/plain','X-GL-TOKEN-EXTERNAL':t.jws},body:t.jwe});
const x=await r.text();let j={};try{j=JSON.parse(x)}catch(e){j={raw:x.slice(0,300)}}
return{ok:r.ok,status:r.status,j};}
const why=j=>String(j.message||(j.errors&&JSON.stringify(j.errors))||j.raw||'no details').slice(0,200);
async function loadDb(b){const l=await b.list({prefix:'crm/v/'});const f=l.blobs.map(x=>x.pathname).sort().pop();const r=await b.get(f||'crm/db.json',{access:'private',useCache:false});return JSON.parse(await new Response(r.stream).text());}
async function saveDb(b,db){feed.flush(db);const body=JSON.stringify(db),o={access:'private',allowOverwrite:true,addRandomSuffix:false,contentType:'application/json'};
await b.put('crm/v/'+Date.now()+'.json',body,o);await b.put('crm/db.json',body,o);
try{const l=await b.list({prefix:'crm/v/'});const old=l.blobs.slice().sort((a,c)=>a.pathname<c.pathname?-1:1).slice(0,-5).map(x=>x.url);if(old.length)await b.del(old);}catch(e){}}
async function mail(to,subject,html){
if(!E.SMTP_PASS)return 'not_configured';
const user=E.SMTP_USER||'support@fareuno.com',port=+(E.SMTP_PORT||465);
const body=`<div style='background:#eef2f5;padding:20px;font-family:Arial,sans-serif'><table role='presentation' width='100%' style='max-width:640px;margin:auto;background:#fff;border-radius:10px;overflow:hidden'><tr><td style='background:#0a2540;color:#fff;padding:18px 22px;font-size:20px;font-weight:bold'><span style='font-size:28px'>\ud83d\udcb3</span>&nbsp; Payment Request</td></tr><tr><td style='padding:22px;color:#1b2430;font-size:15px;line-height:1.5'>${html}</td></tr><tr><td style='background:#f4f6f8;color:#667;font-size:12px;padding:12px 22px'>Fareuno Support</td></tr></table></div>`;
try{const t=require('nodemailer').createTransport({host:E.SMTP_HOST||'smtp.hostinger.com',port,secure:port===465,auth:{user,pass:E.SMTP_PASS}});await t.sendMail({from:'Fareuno Support <'+user+'>',to,subject,html:body});return 'sent';}catch(e){return 'failed: '+e.message;}}
const gmap=s=>{s=String(s||'').toUpperCase();if(s==='SENT_FOR_CAPTURE')return 'paid';if(['CREATED','INPROGRESS','AUTHORIZED'].includes(s))return 'pending';return s?'failed':null;};
async function status(p){
if(!p.statusUrl)return{ok:false,status:0,j:{message:'No status link was saved for this payment'}};
const x=await fetch(p.statusUrl);return{ok:x.ok,status:x.status,j:await x.json().catch(()=>({}))};}
const page=m=>`<!doctype html><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><body style='font-family:system-ui,sans-serif;background:#eceff3;margin:0'><div style='max-width:480px;margin:60px auto;background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 1px 4px #0002'><div style='background:#0a2540;color:#fff;padding:18px 22px;font-weight:bold;font-size:18px'>Fareuno</div><p style='padding:22px;font-size:16px;color:#1b2430'>${esc(m)}</p></div>`;
module.exports=async(req,res)=>{
try{
const sp=new URL(req.url,'http://x').searchParams;
const origin='https://'+(req.headers['x-forwarded-host']||req.headers.host);
const b=await import('@vercel/blob');
const db=await loadDb(b);
const note=(bk,t,u)=>{(bk.comments=bk.comments||[]).push({id:'c'+rid(3),text:t,type:'system',by:u?u.name:'PayGlocal',at:new Date().toISOString()});feed.push({type:'payment',text:bk.id+': '+t,bid:bk.id,by:u?u.name:''});};
const apply=async(bk,p,u)=>{
const r=await status(p);if(!r.ok)return r;
const raw=r.j&&(r.j.status||(r.j.data&&r.j.data.status));p.gstatus=String(raw||'');
const s=gmap(raw);
if(s&&s!==p.status&&p.status!=='paid'&&!(s==='pending')){p.status=s;if(s==='paid')p.paidAt=new Date().toISOString();note(bk,'Payment '+s+': PayGlocal '+p.currency+' '+p.amount.toFixed(2)+(p.gstatus?' ('+p.gstatus+')':''),u);}
return r;};
const cb=sp.get('cb');
if(cb==='payglocal'||cb==='webhook'){
const body=req.body&&typeof req.body==='object'?req.body:{};
let tok=String(body['x-gl-token']||body.token||sp.get('x-gl-token')||req.headers['x-gl-token']||(typeof req.body==='string'?req.body:'')||'');
let info={};try{info=JSON.parse(Buffer.from(tok.split('.')[1]||'','base64url').toString())}catch(e){}
const gid=info.gid||body.gid||sp.get('gid'),mt=info.merchantUniqueId||info.merchantTxnId||body.merchantTxnId||sp.get('merchantTxnId');
let hit=null;for(const bk of db.bookings)for(const p of bk.payments||[])if(p.gateway==='payglocal'&&((gid&&p.ref===gid)||(mt&&p.txnRef===mt)))hit={bk,p};
let msg='We have received your payment details. You will get a confirmation shortly.';
if(hit){try{await apply(hit.bk,hit.p,null);await saveDb(b,db);}catch(e){}
if(hit.p.status==='paid')msg='Payment received. Thank you!';else if(hit.p.status==='failed')msg='The payment was not completed. Please contact Fareuno Support.';}
if(cb==='webhook')return res.status(200).json({received:true});
res.setHeader('content-type','text/html; charset=utf-8');return res.status(200).send(page(msg));}
const ck=(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith('crm_s='));
const[id,exp,sig]=(ck||'').slice(6).split('.');
const me=db.users.find(x=>x.id===id&&x.active);
if(!me||!sig||+exp<Date.now()||crypto.createHmac('sha256',db.secret).update(id+'.'+exp).digest('hex')!==sig)return res.status(401).json({error:'Login required'});
if(req.method==='GET'&&sp.get('diag')==='keys'){
if(me.role!=='admin')return res.status(403).json({error:'Admin only'});
return res.status(200).json({PAYGLOCAL_PRIVATE_KEY:shape('PAYGLOCAL_PRIVATE_KEY','private'),PAYGLOCAL_PUBLIC_CERT:shape('PAYGLOCAL_PUBLIC_CERT','public'),PAYGLOCAL_WEBHOOK_CERT:shape('PAYGLOCAL_WEBHOOK_CERT','public'),PAYGLOCAL_MID:!!E.PAYGLOCAL_MID,PAYGLOCAL_PRIVATE_KID:E.PAYGLOCAL_PRIVATE_KID||null,PAYGLOCAL_PUBLIC_KID:E.PAYGLOCAL_PUBLIC_KID||null});}
if(req.method==='GET'&&sp.get('diag')){
if(me.role!=='admin')return res.status(403).json({error:'Admin only'});
if(!ready())return res.status(400).json({error:'PayGlocal settings are incomplete'});
const body={merchantTxnId:sp.get('fresh')?('T'+Date.now()+rid(3)).toUpperCase():'23AEE8CB6B62EE2AF07',paymentData:{totalAmount:'15',txnCurrency:'USD',billingData:{firstName:'John',lastName:'Denver',addressStreet1:'Test123',addressStreet2:'Punctuality lane',addressCity:'Bangalore',addressState:'Karnataka',addressPostalCode:'560094',addressCountry:'IN',emailId:'johndenver@myemail.com',callingCode:'+91',phoneNumber:'9008018469'}},merchantCallbackURL:'https://api.uat.payglocal.in/gl/v1/payments/merchantCallback'};
try{const r=await initiate(body);return res.status(200).json({env:UAT()?'uat':'prod',http:r.status,status:r.j.status||null,gid:r.j.gid||null,hasRedirect:!!(r.j.data&&r.j.data.redirectUrl),response:r.j});}catch(e){return res.status(200).json({error:String(e.message).slice(0,300)});}}
if(req.method==='GET')return res.status(200).json({ready:ready(),env:UAT()?'uat':'prod',currencies:CURS});
if(req.method!=='POST')return res.status(405).json({error:'Not allowed'});
const q=req.body&&typeof req.body==='object'?req.body:{};
const bk=db.bookings.find(x=>x.id===q.bookingId);if(!bk)return res.status(404).json({error:'Booking not found'});
bk.payments=bk.payments||[];
const usd=p=>p.usd!=null?p.usd:p.amount;
const sum=f=>r2(bk.payments.filter(f).reduce((n,p)=>n+usd(p),0));
const done=async o=>{await saveDb(b,db);return res.status(200).json(o);};
if(q.action==='create'){
if(db.settings.requireVerify===true&&bk.verify&&!['verified','waived'].includes(bk.verify.status))return res.status(403).json({error:'Cardholder verification is required before charging this booking. Verify it on the booking page first'});
if(!['invoice','terminal'].includes(q.method))return res.status(400).json({error:'Choose a method'});
const cur=String(q.currency||'USD');if(!CURS.includes(cur))return res.status(400).json({error:'PayGlocal supports USD, CAD, GBP, EUR and AED'});
const amt=r2(q.amount),eq=cur==='USD'?amt:r2(q.usd);
if(!(amt>0))return res.status(400).json({error:'Enter an amount'});
if(!(eq>0))return res.status(400).json({error:'Enter the equivalent amount in USD'});
const due=r2(bk.total+(Number(bk.extraDue)||0)-sum(p=>p.status==='paid'||p.status==='pending'||p.status==='awaiting'));
if(eq>due+0.005)return res.status(400).json({error:'That is more than the balance still due ('+money(due)+')'});
const p={id:'p'+rid(3),gateway:'payglocal',method:q.method,amount:amt,currency:cur,usd:eq,status:'pending',note:String(q.note||'').slice(0,200),wf:((bk.workflows||[]).find(w=>w.id===q.wf)||{}).id,by:me.name,at:new Date().toISOString()};
if(q.method==='terminal'){p.status='awaiting';p.link=GCC();}
else{
if(!ready())return res.status(400).json({error:'PayGlocal is not fully set up (a setting is missing in the host)'});
if(!bk.customerEmail)return res.status(400).json({error:'The booking has no customer email'});
const bl=bk.billing||{},nm=String(bl.name||bk.customerName||'').trim().split(' ');
const bd={firstName:nm[0]||'Customer',lastName:nm.slice(1).join(' ')||nm[0]||'Customer',emailId:bk.customerEmail};
if(bl.street)bd.addressStreet1=bl.street;if(bl.city)bd.addressCity=bl.city;if(bl.state)bd.addressState=bl.state;if(bl.zip)bd.addressPostalCode=bl.zip;if(bl.apt)bd.addressStreet2=bl.apt;if(bl.country)bd.addressCountry=bl.country;
{const ph=String(bk.customerPhone||'').split('').filter(c=>c>='0'&&c<='9').join('');if(ph.length>=10){bd.phoneNumber=ph.slice(-10);if(bl.country==='US'||bl.country==='CA')bd.callingCode='+1';}}
p.txnRef=(bk.id.split('-').join('')+'P'+rid(3)).toUpperCase();
const r=await initiate({merchantTxnId:p.txnRef,paymentData:{totalAmount:amt.toFixed(2),txnCurrency:cur,billingData:bd},merchantCallbackURL:origin+'/api/pg?cb=payglocal'});
const d=r.j.data||{};
if(!r.ok||!d.redirectUrl)throw new Error('PayGlocal: '+why(r.j));
p.ref=r.j.gid||d.gid||'';p.link=d.redirectUrl;p.statusUrl=d.statusUrl||'';
p.emailStatus=await mail(bk.customerEmail,'Fareuno: payment request for booking '+bk.id,`<p>Hello ${esc(bk.customerName)},</p><p>Please complete your payment of <b>${cur} ${amt.toFixed(2)}</b> for booking <b>${esc(bk.id)}</b> using the button below.</p><table role='presentation' cellpadding='0' cellspacing='0' border='0' style='margin:22px 0'><tr><td bgcolor='#f7b500' style='background:#f7b500;border-radius:6px'><a href='${esc(p.link)}' target='_blank' rel='noopener' style='display:block;padding:13px 26px;font-family:Arial,sans-serif;font-size:16px;font-weight:bold;color:#0a2540;text-decoration:none'><span style='color:#0a2540;text-decoration:none'>Pay now</span></a></td></tr></table><p style='color:#667;font-size:12px;word-break:break-all'>Button not working? Copy this link into your browser:<br><a href='${esc(p.link)}'>${esc(p.link)}</a></p><p style='color:#667;font-size:13px'>You will be taken to PayGlocal's secure payment page. Fareuno never sees your card details.</p>`);}
bk.payments.push(p);note(bk,'Payment requested: PayGlocal '+(p.method==='invoice'?'payment link':'virtual terminal')+' '+cur+' '+amt.toFixed(2)+(cur!=='USD'?' (counts '+money(eq)+')':'')+(p.emailStatus?' (email: '+p.emailStatus+')':''),me);
return done(p);}
const p=bk.payments.find(x=>x.id===q.paymentId&&x.gateway==='payglocal');
if(!p)return res.status(404).json({error:'Payment not found'});
if(q.action==='confirm'){
if(p.method!=='terminal'||p.status!=='awaiting')return res.status(400).json({error:'This payment is not waiting for a terminal transaction'});
const t=String(q.txnId||'').trim();if(t.length<5)return res.status(400).json({error:'Enter the transaction ID from PayGlocal'});
p.status='paid';p.txnId=t.slice(0,60);p.paidAt=new Date().toISOString();note(bk,'Payment received: PayGlocal virtual terminal '+p.currency+' '+p.amount.toFixed(2)+' (transaction '+p.txnId+')',me);
return done(p);}
if(q.action==='refresh'){
if(p.method!=='invoice'||p.status!=='pending'||(!p.ref&&!p.statusUrl))return res.status(200).json(p);
const r=await apply(bk,p,me);if(!r.ok)return res.status(400).json({error:'PayGlocal: '+why(r.j)});
return done(p);}
if(q.action==='cancel'){
if(!['pending','awaiting'].includes(p.status))return res.status(400).json({error:'Only open payments can be cancelled'});
p.status='cancelled';note(bk,'Payment cancelled: PayGlocal '+p.currency+' '+p.amount.toFixed(2)+' (the payment link cannot be withdrawn and expires on its own)',me);return done(p);}
return res.status(400).json({error:'Unknown action'});
}catch(e){res.status(500).json({error:e.message||'Payment error'})}
};
module.exports._t={tokens,gmap};
