'use strict';
/* Cardholder identity verification (Whitepages Pro / Ekata Identity Review).
   Only checks the details the customer supplied. Stores enumerated signals, never raw person data. */
const OK=new Set(['match','partial_match','full_match','matches']);
const BAD=new Set(['no_match','mismatch','no match']);
const ready=()=>!!process.env.WHITEPAGES_API_KEY;
const base=()=>String(process.env.WHITEPAGES_API_URL||'https://api.ekata.com/3.3/identity_review');
function flat(o,pre,out){out=out||{};pre=pre||'';if(Array.isArray(o)){if(o.length&&o.every(x=>typeof x!=='object'))out[pre]=o.map(String).join(',');else o.slice(0,5).forEach((x,i)=>flat(x,pre+'['+i+']',out));}
else if(o&&typeof o==='object'){for(const k of Object.keys(o))flat(o[k],pre?pre+'.'+k:k,out);}else if(o!==null&&o!==undefined)out[pre]=o;return out;}
const safeVal=v=>typeof v==='boolean'||typeof v==='number'||(typeof v==='string'&&/^[a-z0-9_.,-]{1,40}$/.test(v));
function signals(json){const f=flat(json),out={};for(const k of Object.keys(f)){let v=f[k];if(typeof v==='string')v=v.toLowerCase();if(!safeVal(v))continue;const kk=k.toLowerCase();if(!/(match|valid|line_type|prepaid|voip|first_seen|score|warning|risk|type|distance|disposable|velocity|to_name|to_address)/.test(kk))continue;if(/belongs_to|owner|resident_name$|\.name$|^name$/.test(kk))continue;out[kk.replace(/^(response|data|result)\./,'')]=v;if(Object.keys(out).length>=40)break;}return out;}
const pick=(sg,re)=>{for(const k of Object.keys(sg))if(re.test(k))return sg[k];return undefined;};
function verdict(sg){const pn=pick(sg,/phone.*(to_name|name_match)$/),an=pick(sg,/address.*(to_name|name_match)$/),en=pick(sg,/email.*(to_name|name_match)$/);
const vals=[pn,an].filter(x=>x!==undefined).map(x=>String(x).toLowerCase());
const warn=[];const lt=String(pick(sg,/phone.*line_type$/)||'').toLowerCase();if(/voip|prepaid|non_fixed|toll/.test(lt))warn.push('Phone line type: '+lt);
const pp=pick(sg,/prepaid$/);if(pp===true)warn.push('Prepaid phone');
const av=String(pick(sg,/address.*(valid|validity)/)||'').toLowerCase();if(av&&/(invalid|not_valid|false)/.test(av))warn.push('Address not valid');
const pv=pick(sg,/phone.*valid$/);if(pv===false)warn.push('Phone not valid');
let status='review';
if(vals.some(v=>OK.has(v)))status='verified';else if(vals.length&&vals.every(v=>BAD.has(v)))status='failed';
return{status,warn,pn:pn===undefined?'':String(pn),an:an===undefined?'':String(an),en:en===undefined?'':String(en)};}
async function run(bl,cust){
if(!ready())throw new Error('Whitepages is not connected yet. An admin needs to add the Whitepages key in the host settings');
const q=new URLSearchParams();const nm=String(bl.name||cust.name||'').trim();if(nm)q.set('primary.name',nm);
if(bl.phone)q.set('primary.phone',String(bl.phone).replace(/[^\d+]/g,''));
const em=bl.email||cust.email;if(em)q.set('primary.email_address',em);
if(bl.street){q.set('primary.address.street_line_1',bl.street);if(bl.apt)q.set('primary.address.street_line_2',bl.apt);if(bl.city)q.set('primary.address.city',bl.city);if(bl.state)q.set('primary.address.state_code',bl.state);if(bl.zip)q.set('primary.address.postal_code',bl.zip);q.set('primary.address.country_code',String(bl.country||'US').slice(0,2).toUpperCase());}
const headers={accept:'application/json'};
if(String(process.env.WHITEPAGES_AUTH||'query')==='header')headers['x-api-key']=process.env.WHITEPAGES_API_KEY;else q.set('api_key',process.env.WHITEPAGES_API_KEY);
const r=await fetch(base()+'?'+q.toString(),{headers,signal:AbortSignal.timeout(10000)});
const j=await r.json().catch(()=>({}));
if(!r.ok)throw new Error('Whitepages said: '+String(j.message||j.error&&(j.error.message||j.error)||('error '+r.status)).slice(0,140));
const sg=signals(j),v=verdict(sg);
return{status:v.status,signals:sg,warnings:v.warn,phoneToName:v.pn,addressToName:v.an,emailToName:v.en,score:pick(sg,/(identity_)?(risk_)?score$|confidence/)};}
module.exports={ready,run,verdict,signals};
