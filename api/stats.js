const crypto=require('crypto');
const KD={change:'Change',cancellation:'Cancellation',future_credit:'Future credit',chargeback:'Chargeback'};
const r2=n=>Math.round((Number(n)||0)*100)/100;
function calc(db,agent,range,now){
const d=new Date(now);let cut=new Date(0);
if(range==='30d')cut=new Date(now-30*864e5);
else if(range==='month')cut=new Date(d.getFullYear(),d.getMonth(),1);
else if(range==='year')cut=new Date(d.getFullYear(),0,1);
const bks=db.bookings.filter(x=>(agent==='all'||x.createdBy===agent)&&new Date(x.createdAt)>=cut);
const ids=new Set(bks.map(x=>x.id));
let gross=0,cancelledVal=0,cancelled=0,chargebackVal=0;
const byType={flight:{count:0,revenue:0},hotel:{count:0,revenue:0},car:{count:0,revenue:0},cruise:{count:0,revenue:0}};
const tx={};const series={};
const daily=range==='30d'||range==='month';
for(const b of bks){
gross+=b.total||0;if(byType[b.type]){byType[b.type].count++;byType[b.type].revenue+=b.total||0;}
if(b.status==='Cancelled'){cancelled++;cancelledVal+=b.total||0;}
const k=String(b.createdAt).slice(0,daily?10:7);series[k]=series[k]||{k,revenue:0,count:0};series[k].revenue+=b.total||0;series[k].count++;
for(const e of b.events||[]){const n=e.label||KD[e.kind]||e.kind;tx[n]=tx[n]||{name:n,count:0,amount:0};tx[n].count++;tx[n].amount+=e.amount||0;if(e.kind==='chargeback')chargebackVal+=e.amount||0;}}
const au=db.auths.filter(a=>ids.has(a.bookingId));
const collected=bks.reduce((n,b)=>n+(b.payments||[]).filter(x=>x.status==='paid').reduce((m,x)=>m+(x.usd!=null?x.usd:x.amount),0),0);
const comments=db.bookings.reduce((n,b)=>n+(b.comments||[]).filter(c=>c.type==='agent'&&(agent==='all'||c.by===agent)&&new Date(c.at)>=cut).length,0);
for(const t of Object.values(byType))t.revenue=r2(t.revenue);
return{agent,range,bookings:bks.length,gross:r2(gross),net:r2(gross-cancelledVal-chargebackVal),avg:bks.length?r2(gross/bks.length):0,cancelled,cancelledVal:r2(cancelledVal),chargebackVal:r2(chargebackVal),byType,
transactions:Object.values(tx).map(t=>({...t,amount:r2(t.amount)})).sort((a,b)=>b.count-a.count),
auth:{sent:au.length,approved:au.filter(a=>a.status==='approved').length,declined:au.filter(a=>a.status==='declined').length,pending:au.filter(a=>a.status==='pending').length},
collected:r2(collected),comments,series:Object.values(series).sort((a,b)=>a.k<b.k?-1:1).map(s=>({...s,revenue:r2(s.revenue)})).slice(-31)};}
module.exports=async(req,res)=>{
try{
const b=await import('@vercel/blob');
const l=await b.list({prefix:'crm/v/'});const f=l.blobs.map(x=>x.pathname).sort().pop();
const r0=await b.get(f||'crm/db.json',{access:'private',useCache:false});
const db=JSON.parse(await new Response(r0.stream).text());
const ck=(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith('crm_s='));
const[id,exp,sig]=(ck||'').slice(6).split('.');
const me=db.users.find(x=>x.id===id&&x.active);
if(!me||!sig||+exp<Date.now()||crypto.createHmac('sha256',db.secret).update(id+'.'+exp).digest('hex')!==sig)return res.status(401).json({error:'Login required'});
const sp=new URL(req.url,'http://x').searchParams;
const adm=me.role==='admin';
const agent=adm?(sp.get('agent')||me.name):me.name;
const range=['30d','month','year','all'].includes(sp.get('range'))?sp.get('range'):'30d';
const out=calc(db,agent,range,Date.now());
if(adm)out.agents=[...new Set([...db.users.filter(u=>u.active).map(u=>u.name),...db.bookings.map(x=>x.createdBy)])].filter(Boolean).sort();
return res.status(200).json(out);
}catch(e){res.status(500).json({error:e.message||'Could not load metrics'})}
};
module.exports._calc=calc;
