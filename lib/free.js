'use strict';
/* Free cardholder consistency checks. No paid service. These flag mismatches; they cannot prove card ownership. */
const dns=require('dns').promises;
let LP=null;try{LP=require('libphonenumber-js');}catch(e){}
const DISP=new Set('mailinator.com guerrillamail.com 10minutemail.com tempmail.com temp-mail.org yopmail.com trashmail.com sharklasers.com getnada.com throwawaymail.com maildrop.cc dispostable.com fakeinbox.com mintemail.com moakt.com emailondeck.com mohmal.com tempr.email'.split(' '));
const C2={usa:'US',us:'US','united states':'US','united states of america':'US',canada:'CA',ca:'CA',india:'IN',in:'IN',uk:'GB',gb:'GB','united kingdom':'GB',singapore:'SG',sg:'SG',australia:'AU',au:'AU',uae:'AE',ae:'AE'};
const cc=x=>{const s=String(x||'').trim().toLowerCase();if(!s)return'';return C2[s]||(s.length===2?s.toUpperCase():'');};
const toks=s=>String(s||'').toLowerCase().replace(/[^a-z\s]/g,' ').split(/\s+/).filter(t=>t.length>1);
const add=(o,k,level,text)=>o.push({k,level,text});
function phone(bl,out,bc){const raw=String(bl.phone||'').trim();if(!raw)return add(out,'phone','warn','No billing phone number');
if(!LP)return add(out,'phone','warn','Phone format not checked');
const p=LP.parsePhoneNumberFromString(raw,bc||'US');if(!p||!p.isValid())return add(out,'phone','bad','Phone number is not a valid number');
const t=p.getType();add(out,'phone','ok','Phone is valid ('+(t?String(t).toLowerCase().replace(/_/g,' '):'type unknown')+')');
if(t==='VOIP')add(out,'phoneType','warn','Phone is a VoIP line (easy to get, often used in fraud)');
if(bc&&p.country&&p.country!==bc)add(out,'phoneCountry','warn','Phone country ('+p.country+') differs from billing country ('+bc+')');}
async function email(em,out){em=String(em||'').trim().toLowerCase();const m=em.match(/^[^@\s]+@([^@\s]+\.[^@\s]+)$/);if(!m)return add(out,'email','bad','Billing email is not a valid address');
const d=m[1];if(DISP.has(d))return add(out,'email','warn','Email uses a throwaway domain ('+d+')');
try{const r=await Promise.race([dns.resolveMx(d),new Promise((_,j)=>setTimeout(()=>j(new Error('t')),4000))]);if(r&&r.length)add(out,'email','ok','Email domain can receive mail');else add(out,'email','bad','Email domain has no mail server');}
catch(e){if(e.code==='ENOTFOUND'||e.code==='ENODATA')add(out,'email','bad','Email domain does not exist or has no mail server');else add(out,'email','warn','Email domain could not be checked right now');}}
async function addr(bl,out,bc){if(!bl.street||!bl.city)return add(out,'address','warn','Billing address is incomplete');
if(bc&&bc!=='US'&&bc!=='CA')return add(out,'address','warn','Address lookup covers the US and Canada only');
const q=[bl.street,bl.city,bl.state,bl.zip].filter(Boolean).join(', ');
try{const k=process.env.GEOAPIFY_KEY;let hit=null;
if(k){const r=await fetch('https://api.geoapify.com/v1/geocode/search?text='+encodeURIComponent(q)+'&filter=countrycode:'+(bc||'US').toLowerCase()+'&format=json&limit=1&apiKey='+k,{signal:AbortSignal.timeout(6000)});const j=await r.json();const x=(j.results||[])[0];if(x)hit={zip:x.postcode||'',state:x.state_code||'',city:x.city||x.town||x.village||'',street:x.street||'',conf:x.rank&&x.rank.confidence};}
else{const r=await fetch('https://photon.komoot.io/api/?limit=1&lang=en&q='+encodeURIComponent(q),{headers:{'user-agent':'FareunoCRM/1.0 (support@fareuno.com)'},signal:AbortSignal.timeout(6000)});const j=await r.json();const x=((j.features||[])[0]||{}).properties;if(x&&String(x.countrycode||'').toUpperCase()===(bc||'US'))hit={zip:x.postcode||'',state:x.state||'',city:x.city||x.district||'',street:x.street||'',conf:1};}
if(!hit||!hit.street)return add(out,'address','warn','Street address was not found on the map');
const z=String(bl.zip||'').replace(/\s/g,'').toUpperCase().slice(0,5),hz=String(hit.zip||'').replace(/\s/g,'').toUpperCase().slice(0,5);
if(z&&hz&&z!==hz)return add(out,'address','warn','ZIP code ('+bl.zip+') does not match where this street is ('+hit.zip+')');
add(out,'address','ok','Address found and consistent');}
catch(e){add(out,'address','warn','Address could not be checked right now');}}
function names(bk,out){const bl=bk.billing||{},ch=toks(bl.name);if(!ch.length)return add(out,'name','warn','No cardholder name');
if(bl.sameAsPassenger)return add(out,'name','ok','Cardholder is the first passenger');
const others=[bk.customerName].concat((bk.passengers||[]).map(p=>p.name)).map(toks);
const hit=others.some(o=>o.some(t=>ch.includes(t)&&t.length>2));
if(hit)add(out,'name','ok','Cardholder name matches the customer or a passenger');else add(out,'name','warn','Cardholder name is unrelated to the customer and passengers (a third-party card)');}
function ip(bk,out,bc){const a=(bk.auths||[]).filter(x=>x.response&&x.response.ip).sort((x,y)=>String(y.response.at).localeCompare(String(x.response.at)))[0];if(!a)return add(out,'ip','info','Customer IP not captured yet (checked after the customer authorizes)');
const c=cc(a.response.country);if(!c||!bc)return;if(c===bc)add(out,'ip','ok','Customer IP country matches billing country');else add(out,'ip','warn','Customer IP is in '+c+' but the card is billed in '+bc);}
function dupes(bk,db,out){const bl=bk.billing||{},l4=bl.last4;if(!l4||!db)return;const same=db.bookings.filter(b=>b.id!==bk.id&&b.billing&&b.billing.last4===l4&&String(b.billing.cardType||'')===String(bl.cardType||''));
const diffName=same.filter(b=>toks(b.billing.name).join(' ')!==toks(bl.name).join(' '));const diffPh=same.filter(b=>b.billing.phone&&bl.phone&&String(b.billing.phone).replace(/\D/g,'').slice(-10)!==String(bl.phone).replace(/\D/g,'').slice(-10)&&toks(b.billing.name).join(' ')===toks(bl.name).join(' '));
if(diffName.length)add(out,'dupe','warn','Card ending '+l4+' was used on '+diffName.length+' other booking(s) under a different cardholder name ('+diffName.slice(0,3).map(b=>b.id).join(', ')+')');
else if(diffPh.length)add(out,'dupe','warn','Same cardholder and card ending as '+diffPh.slice(0,3).map(b=>b.id).join(', ')+' but a different phone number');
else if(same.length)add(out,'dupe','ok','Card ending '+l4+' was used before with the same cardholder details');}
async function run(bk,db){const bl=bk.billing||{},out=[],bc=cc(bl.country)||'US';
phone(bl,out,bc);names(bk,out);dupes(bk,db,out);ip(bk,out,bc);await Promise.all([email(bl.email||bk.customerEmail,out),addr(bl,out,bc)]);
const order={phone:0,phoneType:1,phoneCountry:2,email:3,address:4,name:5,dupe:6,ip:7};out.sort((a,b)=>(order[a.k]||9)-(order[b.k]||9));
const bad=out.filter(x=>x.level==='bad').length,warn=out.filter(x=>x.level==='warn').length;
return{checks:out,status:bad||warn?'review':'consistent',bad,warn};}
module.exports={run};
