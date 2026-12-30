const feed=require('../lib/feed.js');
const crypto=require('crypto');
const rid=n=>crypto.randomBytes(n).toString('hex');
const r2=n=>Math.round((Number(n)||0)*100)/100;
const money=n=>'$'+Number(n||0).toFixed(2);
const CUR='USD';
const LIVE=()=>process.env.PAYPAL_ENV==='live';
const API=()=>LIVE()?'https://api-m.paypal.com':'https://api-m.sandbox.paypal.com';
const VT=()=>LIVE()?'https://www.paypal.com/virtualterminal':'https://www.sandbox.paypal.com/virtualterminal';
const ST={PAID:'paid',MARKED_AS_PAID:'paid',CANCELLED:'cancelled',CANCELED:'cancelled',REFUNDED:'refunded',PARTIALLY_REFUNDED:'refunded'};
async function loadDb(b){const l=await b.list({prefix:'crm/v/'});const f=l.blobs.map(x=>x.pathname).sort().pop();const r=await b.get(f||'crm/db.json',{access:'private',useCache:false});return JSON.parse(await new Response(r.stream).text());}
async function saveDb(b,db){feed.flush(db);const body=JSON.stringify(db),o={access:'private',allowOverwrite:true,addRandomSuffix:false,contentType:'application/json'};
await b.put('crm/v/'+Date.now()+'.json',body,o);await b.put('crm/db.json',body,o);
try{const l=await b.list({prefix:'crm/v/'});const old=l.blobs.slice().sort((a,c)=>a.pathname<c.pathname?-1:1).slice(0,-5).map(x=>x.url);if(old.length)await b.del(old);}catch(e){}}
async function token(){const id=process.env.PAYPAL_CLIENT_ID,sec=process.env.PAYPAL_CLIENT_SECRET;
if(!id||!sec)throw new Error('PayPal is not connected yet (add PAYPAL_CLIENT_ID and PAYPAL_CLIENT_SECRET)');
const r=await fetch(API()+'/v1/oauth2/token',{method:'POST',headers:{authorization:'Basic '+Buffer.from(id+':'+sec).toString('base64'),'content-type':'application/x-www-form-urlencoded'},body:'grant_type=client_credentials'});
const j=await r.json();if(!r.ok)throw new Error('PayPal sign-in failed: '+(j.error_description||j.error||r.status));return j.access_token;}
async function pp(path,method,body,tok){const r=await fetch(API()+path,{method,headers:{authorization:'Bearer '+tok,'content-type':'application/json'},body:body?JSON.stringify(body):undefined});
const t=await r.text();let j={};try{j=JSON.parse(t)}catch(e){}
if(!r.ok)throw new Error('PayPal: '+(j.message||(j.details&&j.details[0]&&j.details[0].description)||j.name||r.status));return j;}
module.exports=async(req,res)=>{
try{
const b=await import('@vercel/blob');
const db=await loadDb(b);
const ck=(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith('crm_s='));
const[id,exp,sig]=(ck||'').slice(6).split('.');
const me=db.users.find(x=>x.id===id&&x.active);
if(!me||!sig||+exp<Date.now()||crypto.createHmac('sha256',db.secret).update(id+'.'+exp).digest('hex')!==sig)return res.status(401).json({error:'Login required'});
if(req.method==='GET')return res.status(200).json({paypal:{ready:!!(process.env.PAYPAL_CLIENT_ID&&process.env.PAYPAL_CLIENT_SECRET),env:LIVE()?'live':'sandbox'},payglocal:{ready:!!(process.env.PAYGLOCAL_MID&&process.env.PAYGLOCAL_PRIVATE_KEY&&process.env.PAYGLOCAL_PRIVATE_KID&&process.env.PAYGLOCAL_PUBLIC_CERT&&process.env.PAYGLOCAL_PUBLIC_KID),env:process.env.PAYGLOCAL_ENV==='prod'?'prod':'uat'},currency:CUR});
if(req.method!=='POST')return res.status(405).json({error:'Not allowed'});
const q=req.body&&typeof req.body==='object'?req.body:{};
const bk=db.bookings.find(x=>x.id===q.bookingId);if(!bk)return res.status(404).json({error:'Booking not found'});
bk.payments=bk.payments||[];
const note=t=>{(bk.comments=bk.comments||[]).push({id:'c'+rid(3),text:t,type:'system',by:me.name,at:new Date().toISOString()});feed.push({type:'payment',text:bk.id+': '+t,bid:bk.id,by:me.name});};
const sum=f=>r2(bk.payments.filter(f).reduce((n,p)=>n+(p.usd!=null?p.usd:p.amount),0));
const done=async o=>{await saveDb(b,db);return res.status(200).json(o);};
const gw=p=>p.gateway==='paypal'?'PayPal':'PayGlocal';
if(q.action==='create'){
if(db.settings.requireVerify===true&&bk.verify&&!['verified','waived'].includes(bk.verify.status))return res.status(403).json({error:'Cardholder verification is required before charging this booking. Verify it on the booking page first'});
if(!['paypal','payglocal'].includes(q.gateway)||!['invoice','terminal'].includes(q.method))return res.status(400).json({error:'Choose a gateway and a method'});
if(q.gateway==='payglocal')return res.status(400).json({error:'Use the PayGlocal function for PayGlocal payments'});
const amt=r2(q.amount);if(!(amt>0))return res.status(400).json({error:'Enter an amount'});
const due=r2(bk.total+(Number(bk.extraDue)||0)-sum(p=>p.status==='paid'||p.status==='pending'||p.status==='awaiting'));
if(amt>due+0.005)return res.status(400).json({error:'That is more than the balance still due ('+money(due)+')'});
const p={id:'p'+rid(3),gateway:'paypal',method:q.method,amount:amt,currency:CUR,usd:amt,status:'pending',note:String(q.note||'').slice(0,200),wf:((bk.workflows||[]).find(w=>w.id===q.wf)||{}).id,by:me.name,at:new Date().toISOString()};
if(q.method==='terminal'){p.status='awaiting';p.link=VT();}
else{
if(!bk.customerEmail)return res.status(400).json({error:'The booking has no customer email'});
const tok=await token(),nm=String(bk.customerName||'').trim().split(' ');
const inv=await pp('/v2/invoicing/invoices','POST',{detail:{invoice_number:(bk.id+'-P'+(bk.payments.length+1)+'-'+rid(2)).slice(0,25),currency_code:CUR,note:'Booking '+bk.id,payment_term:{term_type:'DUE_ON_RECEIPT'}},primary_recipients:[{billing_info:{name:{given_name:nm[0]||'Customer',surname:nm.slice(1).join(' ')||undefined},email_address:bk.customerEmail}}],items:[{name:('Booking '+bk.id+' ('+bk.type+')').slice(0,200),description:p.note||undefined,quantity:'1',unit_amount:{currency_code:CUR,value:amt.toFixed(2)}}]},tok);
p.ref=String(inv.href||'').split('/').pop();
await pp('/v2/invoicing/invoices/'+p.ref+'/send','POST',{send_to_recipient:true,send_to_invoicer:false,subject:'Fareuno invoice for booking '+bk.id,note:'Thank you for booking with Fareuno.'},tok);
try{const g=await pp('/v2/invoicing/invoices/'+p.ref,'GET',null,tok);p.link=g.detail&&g.detail.metadata&&g.detail.metadata.recipient_view_url||'';}catch(e){}
}
bk.payments.push(p);note('Payment requested: '+gw(p)+' '+(p.method==='invoice'?'invoice':'virtual terminal')+' '+money(amt));
return done(p);}
const p=bk.payments.find(x=>x.id===q.paymentId);
if(!p)return res.status(404).json({error:'Payment not found'});
if(q.action==='confirm'){
if(p.method!=='terminal'||p.status!=='awaiting')return res.status(400).json({error:'This payment is not waiting for a terminal transaction'});
const t=String(q.txnId||'').trim();if(t.length<5)return res.status(400).json({error:'Enter the transaction ID from the gateway'});
p.status='paid';p.txnId=t.slice(0,60);p.paidAt=new Date().toISOString();note('Payment received: '+gw(p)+' virtual terminal '+money(p.amount)+' (transaction '+p.txnId+')');
return done(p);}
if(q.action==='refresh'){
if(p.method!=='invoice'||p.status!=='pending'||!p.ref)return res.status(200).json(p);
const g=await pp('/v2/invoicing/invoices/'+p.ref,'GET',null,await token());
const s=ST[String(g.status||'').toUpperCase()];
if(s&&s!==p.status){p.status=s;if(s==='paid'){p.paidAt=new Date().toISOString();const t=g.payments&&g.payments.transactions&&g.payments.transactions[0];p.txnId=t&&t.payment_id||'';}
note('Payment '+s+': '+gw(p)+' invoice '+money(p.amount)+(p.txnId?' (transaction '+p.txnId+')':''));return done(p);}
return res.status(200).json(p);}
if(q.action==='cancel'){
if(!['pending','awaiting'].includes(p.status))return res.status(400).json({error:'Only open payments can be cancelled'});
if(p.method==='invoice'&&p.ref){try{await pp('/v2/invoicing/invoices/'+p.ref+'/cancel','POST',{send_to_invoicer:false,send_to_recipient:false},await token());}catch(e){return res.status(400).json({error:e.message});}}
p.status='cancelled';note('Payment cancelled: '+gw(p)+' '+money(p.amount));return done(p);}
return res.status(400).json({error:'Unknown action'});
}catch(e){res.status(500).json({error:e.message||'Payment error'})}
};
