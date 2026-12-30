const crypto=require('crypto');
const SC=Object.fromEntries('Alabama:AL,Alaska:AK,Arizona:AZ,Arkansas:AR,California:CA,Colorado:CO,Connecticut:CT,Delaware:DE,District of Columbia:DC,Florida:FL,Georgia:GA,Hawaii:HI,Idaho:ID,Illinois:IL,Indiana:IN,Iowa:IA,Kansas:KS,Kentucky:KY,Louisiana:LA,Maine:ME,Maryland:MD,Massachusetts:MA,Michigan:MI,Minnesota:MN,Mississippi:MS,Missouri:MO,Montana:MT,Nebraska:NE,Nevada:NV,New Hampshire:NH,New Jersey:NJ,New Mexico:NM,New York:NY,North Carolina:NC,North Dakota:ND,Ohio:OH,Oklahoma:OK,Oregon:OR,Pennsylvania:PA,Rhode Island:RI,South Carolina:SC,South Dakota:SD,Tennessee:TN,Texas:TX,Utah:UT,Vermont:VT,Virginia:VA,Washington:WA,West Virginia:WV,Wisconsin:WI,Wyoming:WY,Alberta:AB,British Columbia:BC,Manitoba:MB,New Brunswick:NB,Newfoundland and Labrador:NL,Nova Scotia:NS,Ontario:ON,Prince Edward Island:PE,Quebec:QC,Saskatchewan:SK,Northwest Territories:NT,Nunavut:NU,Yukon:YT'.split(',').map(x=>x.split(':')));
module.exports=async(req,res)=>{
try{
const b=await import('@vercel/blob');
const r0=await b.get('crm/db.json',{access:'private',useCache:false});
const db=JSON.parse(await new Response(r0.stream).text());
const ck=(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith('crm_s='));
const[id,exp,sig]=(ck||'').slice(6).split('.');
if(!sig||+exp<Date.now()||crypto.createHmac('sha256',db.secret).update(id+'.'+exp).digest('hex')!==sig||!db.users.some(x=>x.id===id&&x.active))return res.status(401).json({error:'Login required'});
const sp=new URL(req.url,'http://x').searchParams;
const q=String(sp.get('q')||'').slice(0,120),c=sp.get('c')==='CA'?'ca':'us',k=process.env.GEOAPIFY_KEY;
if(k){
const r=await fetch('https://api.geoapify.com/v1/geocode/autocomplete?text='+encodeURIComponent(q)+'&filter=countrycode:'+c+'&format=json&limit=6&lang=en&apiKey='+k);const j=await r.json();
return res.status(200).json((j.results||[]).map(x=>({label:x.formatted,street:[x.housenumber,x.street].filter(Boolean).join(' ')||x.address_line1||'',city:x.city||x.town||x.village||'',state:x.state_code||'',zip:x.postcode||'',country:String(x.country_code||c).toUpperCase()})));}
const bb=c==='ca'?'-141,41.6,-52,83.2':'-125,24,-66,50';
const r=await fetch('https://photon.komoot.io/api/?limit=10&lang=en&bbox='+bb+'&q='+encodeURIComponent(q),{headers:{'user-agent':'FareunoCRM/1.0 (support@fareuno.com)'}});
const j=await r.json();
return res.status(200).json((j.features||[]).map(f=>f.properties||{}).filter(x=>String(x.countrycode||'').toLowerCase()===c&&(x.street||x.housenumber||x.name)).slice(0,6).map(x=>{const st=[x.housenumber,x.street||x.name].filter(Boolean).join(' '),sc=SC[x.state]||x.state||'',ct=x.city||x.district||'';return{label:[st,ct,sc,x.postcode].filter(Boolean).join(', '),street:st,city:ct,state:sc,zip:x.postcode||'',country:c.toUpperCase()};}));
}catch(e){res.status(503).json({error:'Address lookup is busy, please type the address'})}
};
