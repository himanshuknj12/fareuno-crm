'use strict';
/* Notification feed. Events are queued while a request runs and written into db.feed when the database is saved. */
const Q=[];let N=0;
exports.push=o=>{try{Q.push(Object.assign({at:new Date().toISOString()},o,{text:String(o.text||'').slice(0,220)}));if(Q.length>200)Q.shift();}catch(e){}};
exports.flush=db=>{if(!Q.length)return;db.feed=db.feed||[];while(Q.length){db.feed.push(Object.assign({id:'n'+Date.now().toString(36)+(N++).toString(36)},Q.shift()));}if(db.feed.length>300)db.feed.splice(0,db.feed.length-300);};
exports.kind=(type,text)=>{const t=String(text||'');if(type==='agent')return'comment';if(/^Booking created/i.test(t))return'booking';if(/^Chat request/i.test(t)||/request REQ-/i.test(t))return'request';if(/payment|paid|charge|refund|invoice|chargeback/i.test(t))return'payment';if(/authoriz|approved|declined/i.test(t))return'auth';if(/call (from|to)/i.test(t))return'call';return'event';};
