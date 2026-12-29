/* HR module: attendance, leave and payroll calculations (pure functions, no I/O). */
const r2=n=>Math.round((Number(n)||0)*100)/100;
const DCFG={tz:'Asia/Kolkata',currency:'USD',weekOff:[0,6],lateAfter:'10:15',fullDayHours:6,halfDayHours:3,
 leaveTypes:[{name:'Casual',days:12,paid:true},{name:'Sick',days:8,paid:true},{name:'Earned',days:10,paid:true},{name:'Unpaid',days:0,paid:false}],holidays:[]};
const HR=db=>db.hr=db.hr||{docs:[],acks:{}};
const hrx=db=>{const h=HR(db);h.att=h.att||{};h.leaves=h.leaves||[];h.payroll=h.payroll||{};return h;};
const cfgOf=db=>Object.assign({},DCFG,(db.hr&&db.hr.cfg)||{});
function zparts(d,tz){const f=new Intl.DateTimeFormat('en-CA',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});const o={};for(const p of f.formatToParts(d))o[p.type]=p.value;return{y:+o.year,m:+o.month,d:+o.day,h:+o.hour,mi:+o.minute,s:+o.second};}
const pad=n=>String(n).padStart(2,'0');
const dateOf=(d,tz)=>{const p=zparts(new Date(d),tz);return p.y+'-'+pad(p.m)+'-'+pad(p.d);};
const timeOf=(d,tz)=>{const p=zparts(new Date(d),tz);return pad(p.h)+':'+pad(p.mi);};
function zonedToIso(date,hhmm,tz){const[y,m,d]=date.split('-').map(Number),[h,mi]=hhmm.split(':').map(Number);const want=Date.UTC(y,m-1,d,h,mi);let g=want;for(let i=0;i<3;i++){const p=zparts(new Date(g),tz);g-=Date.UTC(p.y,p.m-1,p.d,p.h,p.mi)-want;}return new Date(g).toISOString();}
const isDate=s=>/^\d{4}-\d{2}-\d{2}$/.test(String(s))&&!isNaN(new Date(s+'T00:00:00Z'));
const dow=s=>new Date(s+'T00:00:00Z').getUTCDay();
const addDays=(s,n)=>new Date(new Date(s+'T00:00:00Z').getTime()+n*864e5).toISOString().slice(0,10);
function range(from,to){const o=[];for(let d=from;d<=to;d=addDays(d,1)){o.push(d);if(o.length>400)break;}return o;}
function monthDates(month){const[y,m]=month.split('-').map(Number);const last=new Date(Date.UTC(y,m,0)).getUTCDate();return range(month+'-01',month+'-'+pad(last));}
function kindOf(cfg,date){if(cfg.holidays.some(h=>h.date===date))return'holiday';if(cfg.weekOff.includes(dow(date)))return'off';return'work';}
function leaveDays(cfg,from,to,half){let n=0;for(const d of range(from,to))if(kindOf(cfg,d)==='work')n++;if(half)return from===to&&n===1?0.5:0;return n;}
const typeOf=(cfg,name)=>cfg.leaveTypes.find(t=>t.name===name);
function balances(db,uid,year){const cfg=cfgOf(db),h=hrx(db);return cfg.leaveTypes.map(t=>{const mine=h.leaves.filter(l=>l.uid===uid&&l.type===t.name&&String(l.from).slice(0,4)===String(year));const used=mine.filter(l=>l.status==='approved').reduce((n,l)=>n+l.days,0),pending=mine.filter(l=>l.status==='pending').reduce((n,l)=>n+l.days,0);return{name:t.name,paid:t.paid,quota:t.days,used,pending,left:t.days>0?Math.max(0,t.days-used-pending):null};});}
function clockIn(db,u,now){const cfg=cfgOf(db),h=hrx(db),date=dateOf(now,cfg.tz);const a=h.att[u.id]=h.att[u.id]||{};if(a[date]&&a[date].in)return{rec:a[date],already:true,date};a[date]={in:new Date(now).toISOString(),out:''};return{rec:a[date],already:false,date};}
function dayAtt(cfg,rec){if(!rec||!rec.in)return{credit:0,late:false,missingOut:false,hours:0};const late=timeOf(rec.in,cfg.tz)>cfg.lateAfter;if(!rec.out)return{credit:1,late,missingOut:true,hours:0};const hrs=(new Date(rec.out)-new Date(rec.in))/36e5;return{credit:hrs>=cfg.fullDayHours?1:hrs>=cfg.halfDayHours?0.5:0,late,missingOut:false,hours:r2(hrs)};}
function monthCalc(db,uid,month,today){const cfg=cfgOf(db),h=hrx(db),att=h.att[uid]||{};const leaves=h.leaves.filter(l=>l.uid===uid&&l.status==='approved');
const rows=[];const t={workingDays:0,present:0,paidLeave:0,unpaidLeave:0,absent:0,lopDays:0,late:0,missingOut:0,holidays:0,offs:0};
for(const date of monthDates(month)){const kind=kindOf(cfg,date),rec=att[date];
 if(kind!=='work'){rows.push({date,status:kind==='holiday'?'Holiday':'Weekly off',kind,in:rec&&rec.in||'',out:rec&&rec.out||''});if(kind==='holiday')t.holidays++;else t.offs++;continue;}
 if(date>today){rows.push({date,status:'Upcoming',kind:'future'});continue;}
 t.workingDays++;
 const lv=leaves.find(l=>l.from<=date&&date<=l.to),frac=lv?(lv.half?0.5:1):0,ty=lv?typeOf(cfg,lv.type):null,paid=lv&&ty?ty.paid:false;
 const a=dayAtt(cfg,rec),paidCr=lv&&paid?frac:0,unpaidFr=lv&&!paid?frac:0;
 const credit=Math.min(1-unpaidFr,paidCr+a.credit),lop=r2(1-credit);
 t.present+=Math.min(a.credit,1);t.paidLeave+=paidCr;t.unpaidLeave+=unpaidFr;t.lopDays+=lop;t.absent+=Math.max(0,lop-unpaidFr);if(a.late)t.late++;if(a.missingOut)t.missingOut++;
 const status=lv&&frac===1?(paid?'On leave':'Unpaid leave'):credit>=1?'Present':credit>0?(lv?'Half day + leave':'Half day'):'Absent';
 rows.push({date,status,kind:'work',in:rec&&rec.in||'',out:rec&&rec.out||'',hours:a.hours,late:a.late,missingOut:a.missingOut,leave:lv?lv.type:'',credit,lop});}
for(const k of Object.keys(t))t[k]=r2(t[k]);return{month,rows,totals:t};}
function payrollRow(db,u,month,today){const s=u.salary;if(!s||!(s.monthly>=0)||s.monthly===undefined)return null;const m=monthCalc(db,u.id,month,today),t=m.totals;
const allow=(s.allowances||[]).map(x=>({name:x.name,amount:r2(x.amount)})),ded=(s.deductions||[]).map(x=>({name:x.name,amount:r2(x.amount)}));
const gross=r2(s.monthly+allow.reduce((n,x)=>n+x.amount,0)),perDay=t.workingDays?gross/t.workingDays:0,lopAmt=r2(perDay*t.lopDays),dedTotal=r2(ded.reduce((n,x)=>n+x.amount,0));
return{uid:u.id,name:u.name,dept:u.dept||'',month,workingDays:t.workingDays,present:t.present,paidLeave:t.paidLeave,unpaidLeave:t.unpaidLeave,absent:t.absent,lopDays:t.lopDays,late:t.late,basic:r2(s.monthly),allowances:allow,deductions:ded,gross,perDay:r2(perDay),lopAmt,dedTotal,net:Math.max(0,r2(gross-lopAmt-dedTotal)),currency:cfgOf(db).currency};}
module.exports={DCFG,cfgOf,hrx,zparts,dateOf,timeOf,zonedToIso,isDate,dow,addDays,range,monthDates,kindOf,leaveDays,typeOf,balances,clockIn,dayAtt,monthCalc,payrollRow,r2};
