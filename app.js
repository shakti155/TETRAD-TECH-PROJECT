// Local demo session: this page is the command-centre dashboard and has no separate login route.
if(localStorage.getItem('tn_role') !== 'admin') localStorage.setItem('tn_role', 'admin');
async function ensureAdminSession(){
  if(localStorage.getItem('tn_token'))return true;
  try{const r=await fetch('/api/admin-session',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});const j=await r.json();if(j.ok&&j.token){localStorage.setItem('tn_token',j.token);return true;}}catch(e){}
  return false;
}
ensureAdminSession();
function adminLogout(){localStorage.removeItem('tn_role');localStorage.removeItem('tn_token');location.reload();}
// TN AI-S05 frontend AI engine (simulated) — later replace with Worker + D1 fetch
const DISTRICTS = {"Chennai":[13.08,80.27],"Chengalpattu":[12.7,79.98],"Cuddalore":[11.75,79.75],"Nagapattinam":[10.77,79.84],"Madurai":[9.93,78.12],"Coimbatore":[11.01,76.95],"Tirunelveli":[8.71,77.75],"Thoothukudi":[8.76,78.2],"Villupuram":[11.94,79.49],"Dindigul":[10.36,77.97]};
const NEED_KW = {rescue:["trapped","stuck","rescue","save","drown","stranded","boat"],medical:["medical","hospital","medicine","injured","blood","ambulance","pregnant"],water:["water","drinking","thirst"],food:["food","hungry","meal","ration"],shelter:["shelter","camp","home flooded","roof","evacuat"],power:["power","current","electricity","wire"]};
const URG_KW = [["trapped",25],["stuck",20],["drown",30],["baby",18],["pregnant",22],["elderly",12],["no food",12],["pls urgent",15],["help",8],["flood",8],["rain",3]];

let RAW = [
["SMS","DEMO-SMS-001","Water entered house in Velachery Chennai, need rescue, 2 kids trapped","DEMO-SMS-001"],
["SMS","DEMO-SMS-001","Water entered house in Velachery, Chennai need rescue 2 kids trapped!","DEMO-SMS-001"],
["Call","DEMO-CALL-001","Transcript: stuck on roof in Nagapattinam, family of 5, water rising fast","DEMO-CALL-001"],
["WhatsApp","DEMO-WA-001","Need drinking water in Cuddalore camp, 200 people","DEMO-WA-001"],
["SMS","DEMO-SMS-002","Chengalpattu: pregnant woman needs ambulance, contractions started","DEMO-SMS-002"],
["WhatsApp","DEMO-WA-002","Chennai Anna Nagar: elderly stuck 2nd floor, need food","DEMO-WA-002"],
["Call","DEMO-CALL-002","Transcript: boat needed in Thoothukudi harbour area, 10 fishermen stranded","DEMO-CALL-002"],
["SMS","DEMO-SMS-003","Need shelter in Tirunelveli, house collapsed","DEMO-SMS-003"],
["SMS","DEMO-WA-001","Need drinking water in Cuddalore camp 200 people urgent","DEMO-WA-001"],
["WhatsApp","DEMO-WA-003","Villupuram: road blocked, need evacuation bus","DEMO-WA-003"],
["Call","DEMO-CALL-003","Transcript: Dindigul hillside landslide risk, 3 houses cracked","DEMO-CALL-003"],
["SMS","DEMO-SMS-004","Madurai: baby needs milk powder, shop closed 2 days","DEMO-SMS-004"],
["WhatsApp","DEMO-WA-004","Chennai OMR: office basement flooded, cars stuck, no one trapped","DEMO-WA-004"],
["SMS","DEMO-SMS-005","Nagapattinam fishing hamlet: 15 boats damaged, need relief","DEMO-SMS-005"],
["SMS","DEMO-SMS-006","Tirunelveli junction: blood needed O+ve for injured","DEMO-SMS-006"],
];

let messages = [];
function norm(s){return s.toLowerCase().replace(/[^a-z0-9 ]/g,"").replace(/\s+/g," ").trim();}
function extractDistrict(t){for(const d in DISTRICTS){if(t.toLowerCase().includes(d.toLowerCase()))return d;}return "Chennai";}
function extractNeed(t){t=t.toLowerCase();for(const n in NEED_KW){if(NEED_KW[n].some(k=>t.includes(k)))return n;}return "rescue";}
function urgency(t, repeats){let s=30;const low=t.toLowerCase();
  // negation guard: "no one trapped / nobody stuck / no casualties" must NOT score
  const neg=/(no one trapped|nobody trapped|no one stuck|nobody stuck|no casualties|no one injured|all safe)/.test(low);
  for(const [k,v] of URG_KW){if(k==="trapped"&&neg)continue;if(k==="stuck"&&neg)continue;if(low.includes(k))s+=v;}
  if(neg)s-=20; // downgrade all-clear reports
  // vulnerability boosters
  if(/kid|child|baby|infant/.test(low))s+=10; if(/pregnant/.test(low))s+=8;
  s+=Math.min(15,repeats*7);return Math.max(5,Math.min(99,s));}
function prio(s){return s>=80?"P1":s>=60?"P2":s>=40?"P3":"P4";}

function processRaw(){
  const seen={}; messages=[];
  RAW.forEach(([ch,from,text],i)=>{
    const n=norm(text).slice(0,60);
    const key=from+"|"+n.slice(0,30);
    let isDup=false;
    for(const k in seen){ if(n && seen[k].norm===n){isDup=true;seen[k].dups++;break;} }
    if(!isDup){ seen[key]={norm:n,dups:0}; }
  });
  const groups={};
  RAW.forEach(([ch,from,text],i)=>{
    const n=norm(text);
    let gkey=null;
    for(const k in groups){ const gn=groups[k][0].norm; if(n===gn || (n.length>20 && gn.length>20 && (n.includes(gn.slice(0,40))||gn.includes(n.slice(0,40))))){gkey=k;break;} }
    if(!gkey){gkey="g"+i;groups[gkey]=[];}
    groups[gkey].push({id:"M"+(i+1),channel:ch,from,text,norm:n,district:extractDistrict(text),need:extractNeed(text)});
  });
  messages=[];
  Object.values(groups).forEach(g=>{
    const repeats=g.length-1;
    const base=g[0];
    const score=urgency(base.text,repeats);
    messages.push({...base,score,prio:prio(score),dups:repeats,allIds:g.map(x=>x.id).join(",")});
    g.slice(1).forEach(d=>messages.push({...d,score,prio:prio(score),dups:-1,mergedInto:base.id}));
  });
  messages.sort((a,b)=>b.score-a.score);
}

let contacts=[
{n:"SEOC Duty Officer",p:"+91-44-2859-3900",d:"Chennai",g:"Revenue Dept",sms:true,call:false,wa:false,waNum:"",em:"",mail:false},
{n:"NDRF Team 4",p:"TEST-NUMBER-001",d:"Nagapattinam",g:"NDRF",sms:true,call:true,wa:true,waNum:"TEST-NUMBER-001",em:"",mail:false},
{n:"Volunteer - Velachery",p:"TEST-NUMBER-002",d:"Chennai",g:"Volunteer",sms:true,call:false,wa:true,waNum:"TEST-NUMBER-002",em:"",mail:false}];
function audienceFor(ch){return contacts.filter(c=>ch==="sms"?c.sms:ch==="call"?c.call:ch==="wa"?c.wa:ch==="mail"?c.mail:false).map(c=>ch==="wa"?(c.waNum||c.p):ch==="mail"?c.em:c.p).filter(Boolean);}

function render(){
  const uniq=messages.filter(m=>m.dups>=0);
  const dups=messages.filter(m=>m.dups===-1).length;
  document.getElementById("kpiTotal").textContent=messages.length;
  document.getElementById("kpiDup").textContent=dups;
  document.getElementById("kpiUnique").textContent=uniq.length;
  document.getElementById("kpiCrit").textContent=uniq.filter(m=>m.prio==="P1").length;
  document.getElementById("inboxCount").textContent=messages.length;
  // inbox table
  const fc=document.getElementById("filterChannel").value, fd=document.getElementById("filterDup").value;
  let rows=messages.filter(m=>(!fc||m.channel===fc)&&(!fd||(fd==="unique"?m.dups>=0:m.dups===-1)));
  document.getElementById("inboxTable").innerHTML=rows.map(m=>`<tr class="${m.dups===-1?'bg-amber-50':''}"><td class="p-2 font-mono">${m.id}</td><td class="p-2"><span class="badge chan-${m.channel}">${m.channel}</span></td><td class="p-2">${m.text}<div class="text-[11px] text-slate-500">${m.from} • ${m.allIds||m.id}</div></td><td class="p-2">${m.district}</td><td class="p-2">${m.need}</td><td class="p-2 font-bold">${m.score}</td><td class="p-2">${m.dups===-1?`<span class="badge bg-amber-200">DUPLICATE→${m.mergedInto}</span>`:`<span class="badge prio-${m.prio}">${m.prio}</span>`}</td></tr>`).join("");
  // top table
  document.getElementById("topTable").innerHTML=uniq.slice(0,5).map(m=>`<tr><td class="p-2"><span class="badge prio-${m.prio}">${m.prio}</span></td><td class="p-2">${m.text}</td><td class="p-2">${m.district}</td><td class="p-2">${m.need}</td><td class="p-2"><div class="urgbar"><div style="width:${m.score}%;background:${m.score>=80?'#dc2626':m.score>=60?'#ea580c':'#16a34a'}"></div></div><span class="text-xs">${m.score}</span></td><td class="p-2 flex gap-1"><button onclick="act('${m.id}','Dispatched')" class="text-xs bg-govblue text-white px-2 py-0.5 rounded">Dispatch</button><button onclick="act('${m.id}','Called')" class="text-xs bg-purple-700 text-white px-2 py-0.5 rounded">Call</button></td></tr>`).join("");
  // priority list
  document.getElementById("priorityList").innerHTML=uniq.map((m,i)=>{const done=dispatched.has(m.id);return `<div class="border rounded p-2 flex flex-wrap items-center gap-2 ${m.prio==='P1'&&!done?'border-red-500 bg-red-50':done?'border-green-500 bg-green-50':''}"><span class="font-black">#${i+1}</span><span class="badge prio-${m.prio}">${m.prio} ${m.score}</span><span class="badge chan-${m.channel}">${m.channel}</span><span class="flex-1 min-w-[200px]"><b>${m.district} • ${m.need}</b> — ${m.text} ${m.dups>0?`<span class="text-xs text-amber-700">(+${m.dups} duplicates merged)</span>`:""}</span><span class="text-xs font-bold ${done?'text-green-700':'text-slate-500'}">${done?'✓ Dispatched':'Pending'}</span>${done?`<span class="text-xs text-green-700 font-bold">Done</span>`:`<button onclick="act('${m.id}','Dispatched')" class="text-xs bg-govblue text-white px-2 py-1 rounded">Dispatch</button>`}</div>`;}).join("");
  // districts
  const dc={}; uniq.forEach(m=>dc[m.district]=(dc[m.district]||0)+1);
  document.getElementById("districtList").innerHTML=Object.entries(dc).sort((a,b)=>b[1]-a[1]).map(([d,c])=>`<div class="flex items-center gap-2"><span class="flex-1">${d}</span><span class="bg-slate-100 px-2 rounded font-bold">${c}</span></div>`).join("");
  renderContacts(); renderAudiences(); drawCharts(uniq); plotMap(uniq);
}

const dispatched=new Set();
function act(id,what){dispatched.add(id);render();logSms(`${id} → ${what} (per-user channels)`);}
function simulateIncoming(){const pool=[["SMS","DEMO-SMS-007","Chennai Pallikaranai: water rising, infant + mother need rescue"],["WhatsApp","DEMO-WA-005","Cuddalore: need tarpaulin sheets for 50 families"]]; const p=pool[Math.floor(Math.random()*pool.length)]; RAW.push(p); processRaw(); render();}
function addContact(){const n=document.getElementById("cName").value||"Unnamed",p=document.getElementById("cPhone").value||"",d=document.getElementById("cDist").value,g=document.getElementById("cGroup").value;
const c={n,p,d,g,sms:document.getElementById("cSms").checked,call:document.getElementById("cCall").checked,wa:document.getElementById("cWaOpt").checked,waNum:document.getElementById("cWa").value||p,em:document.getElementById("cMail").value||"",mail:document.getElementById("cMailOpt").checked};
if(!p){alert("Enter phone number");return;} contacts.push(c); persistContact(c); renderContacts();}
async function persistContact(c){try{await fetch("/api/contacts",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({name:c.n,phone:c.p,district:c.d,grp:c.g,ch_sms:c.sms?1:0,ch_call:c.call?1:0,ch_wa:c.wa?1:0,wa_number:c.waNum,email:c.em,ch_mail:c.mail?1:0})});}catch(e){/* local-only demo */}}
function deleteContact(i){if(!confirm("Delete "+contacts[i].n+" "+contacts[i].p+" from Registry (all channels)?"))return;contacts.splice(i,1);render();}
function deleteByPhone(phone){const i=contacts.findIndex(c=>c.p===phone||c.waNum===phone);if(i>=0)deleteContact(i);}
function quickAdd(ch){const map={sms:"smsAddNum",call:"callAddNum",wa:"waAddNum",mail:"mailAddId"};const el=document.getElementById(map[ch]);const v=(el.value||"").trim();if(!v){alert("Enter a number/ID");return;}
  const base={n:"Manual-"+v.slice(-4),p:ch==="mail"?"MAIL-"+v:v,d:"Chennai",g:"Citizen",sms:false,call:false,wa:false,waNum:"",em:"",mail:false};
  if(ch==="sms"){base.p=v;base.sms=true;} if(ch==="call"){base.p=v;base.call=true;}
  if(ch==="wa"){base.p=v;base.waNum=v;base.wa=true;}
  if(ch==="mail"){base.em=v;base.mail=true;base.p="MAIL-"+v;}
  contacts.push(base);persistContact(base);el.value="";render();}
function audRow(c){const i=contacts.indexOf(c);const label=c.waNum&&c.waNum!==c.p?c.p+" / "+c.waNum:c.p;return `<div class="flex items-center gap-2 bg-slate-50 rounded px-2 py-1"><span class="flex-1 truncate"><b>${c.n}</b> <span class="font-mono text-xs">${label}</span></span><button onclick="deleteContact(${i})" class="c-del" title="Delete from Registry">✕</button></div>`;}
function renderAudiences(){const S=(id,arr)=>{const e=document.getElementById(id);if(e)e.innerHTML=arr.length?arr.map(audRow).join(""):'<div class="text-xs text-slate-400 p-2">No contacts for this channel yet — add above or upload CSV.</div>';};
  S("smsList",contacts.filter(c=>c.sms));S("callList",contacts.filter(c=>c.call));S("waList",contacts.filter(c=>c.wa));S("mailList",contacts.filter(c=>c.mail));S("combList",contacts);
  const sc=document.getElementById("smsCount");if(sc)sc.textContent=`Audience: ${audienceFor("sms").length} SMS-opted`;
  const cp=document.getElementById("combPreview");  if(cp){const chs=combChannels();cp.innerHTML=["sms","call","whatsapp","mail"].map(k=>`<div class="flex gap-2 text-xs p-1 border-b"><b class="w-24">${k.toUpperCase()}</b><span>${chs.includes(k)?audienceFor(k==="whatsapp"?"wa":k).length+" recipients":"— off —"}</span></div>`).join("");}}
// CSV: headers phone, whatsapp, email (+name, district)
function parseCSV(t){const lines=t.trim().split(/\r?\n/);if(!lines.length)return[];const h=lines[0].split(",").map(s=>s.trim().toLowerCase());const idx=n=>h.findIndex(x=>x===n||x.includes(n));
  const pi=idx("phone"),wi=h.findIndex(x=>x.includes("whatsapp")||x==="wa"||x.includes("wa_")),ei=h.findIndex(x=>x.includes("email")||x.includes("mail")),ni=idx("name"),di=idx("district");
  const hasH=pi>=0||wi>=0||ei>=0;const rows=hasH?lines.slice(1):lines;let n=0;
  rows.forEach(r=>{if(!r.trim())return;const cols=r.split(",").map(s=>s.trim());let p,wa,em;
    if(hasH){p=pi>=0?cols[pi]:"";wa=wi>=0?cols[wi]:"";em=ei>=0?cols[ei]:"";}else{p=cols[0]||"";wa=cols[1]||"";em=cols[cols.length>=4?3:2]||"";}
    if(!p&&!wa&&!em)return;
    const c={n:(ni>=0&&cols[ni])||("CSV-"+(++n)),p:p||wa||em,d:(di>=0&&cols[di])||"Chennai",g:"Citizen",sms:!!p,call:!!p,wa:!!wa,waNum:wa||"",em:em||"",mail:!!em};
    if(!contacts.some(x=>x.p===c.p&&x.em===c.em)){contacts.push(c);persistContact(c);}});
  return n||rows.length;}
function importCSV(ev,defaults){const f=ev.target.files[0];if(!f)return;const r=new FileReader();r.onload=()=>{try{const added=parseCSV(r.result);
  // enable the channel of the panel by default for newly added rows
  contacts.forEach(c=>{if(defaults==="sms")c.sms=c.sms||!!c.p;if(defaults==="call")c.call=c.call||!!c.p;if(defaults==="wa")c.wa=c.wa||!!c.waNum;if(defaults==="mail")c.mail=c.mail||!!c.em;});
  render();alert("CSV imported (~"+added+" rows) into Registry.");}catch(e){alert("CSV parse error: "+e);}ev.target.value="";};r.readAsText(f);}
function exportCSV(which){const map={sms:c=>c.sms,call:c=>c.call,wa:c=>c.wa,mail:c=>c.mail,combined:()=>true};
  const rows=contacts.filter(map[which]||(()=>true));
  const csv="name,phone,district,group,whatsapp,email,sms,call,wa,mail\n"+rows.map(c=>[c.n,c.p,c.d,c.g,c.waNum||"",c.em||"",c.sms?1:0,c.call?1:0,c.wa?1:0,c.mail?1:0].join(",")).join("\n");
  const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([csv],{type:"text/csv"}));a.download=which+"-audience.csv";a.click();}
// Combined
let combSel=["sms"];
const combMap={sms:"sms",call:"call",wa:"whatsapp",mail:"mail"};
function combSyncUI(){document.querySelectorAll("#combChannels .ch-pill").forEach(b=>{const full=combMap[b.dataset.ch]||b.dataset.ch;const on=combSel.includes(full);b.className="ch-pill "+(on?"on c-sms":"off");});
  const needNum=combSel.some(c=>["sms","call","whatsapp"].includes(c));const needMail=combSel.includes("mail");
  const nb=document.getElementById("combNumBox"),mb=document.getElementById("combMailBox");
  if(nb)nb.classList.toggle("hidden",!needNum);if(mb)mb.classList.toggle("hidden",!needMail);}
function combToggle(ch){const full=combMap[ch]||ch;combSel=combSel.includes(full)?combSel.filter(x=>x!==full):[...combSel,full];if(!combSel.length)combSel=[full];combSyncUI();renderAudiences();}
function combChannels(){return combSel;}
async function combSend(){const msg=document.getElementById("combBody").value;
  // ad-hoc numbers/IDs → save into Registry first
  const nums=(document.getElementById("combNums").value||"").split(",").map(s=>s.trim()).filter(Boolean);
  const mails=(document.getElementById("combMails").value||"").split(",").map(s=>s.trim()).filter(Boolean);
  nums.forEach(v=>{if(!contacts.some(c=>c.p===v)){const c={n:"Combined-"+v.slice(-4),p:v,d:"Chennai",g:"Citizen",sms:combSel.includes("sms"),call:combSel.includes("call"),wa:combSel.includes("whatsapp"),waNum:combSel.includes("whatsapp")?v:"",em:"",mail:false};contacts.push(c);persistContact(c);}});
  mails.forEach(v=>{if(!contacts.some(c=>c.em===v)){const c={n:"Combined-"+v.split("@")[0],p:"MAIL-"+v,d:"Chennai",g:"Citizen",sms:false,call:false,wa:false,waNum:"",em:v,mail:true};contacts.push(c);persistContact(c);}});
  render();
  const res=await apiSend("/api/dispatch",{contactPhones:contacts.map(c=>c.p),smsNumbers:audienceFor("sms"),callNumbers:audienceFor("call"),emails:audienceFor("mail"),channels:combSel,message:msg,subject:"TNSDMA Emergency Alert",sender:"TNSDMA"});
  document.getElementById("combLog").innerHTML=`<div class="p-2 bg-green-50 rounded text-xs">✅ Combined → ${combSel.join("+")} | Registry:${contacts.length} + ${nums.length} numbers + ${mails.length} mails | ${JSON.stringify(res).slice(0,250)}</div>`;logSms(`Combined [${combSel.join("+")}] → ${JSON.stringify(res).slice(0,200)}`);}
// Web automation (WhatsApp and Gmail via local Chrome — server.js + auto.js)
async function waStatus(){return await apiSend("/api/wa-status",{});}
async function waConnect(){const l=document.getElementById("waLog");l.innerHTML=`<div class="p-2 bg-blue-50 rounded text-xs">Opening WhatsApp Web… scan the QR with your phone. Then click Send again.</div>`;await apiSend("/api/wa-status",{});refreshAutoStatus();}
async function refreshAutoStatus(){try{const w=await apiSend("/api/wa-status",{});const e1=document.getElementById("waAutoState");if(e1)e1.innerHTML=w.logged?`<span class="text-green-700 font-bold">● Connected</span>`:`<span class="text-amber-700 font-bold">○ Not connected</span> <button onclick="waConnect()" class="underline">Connect WhatsApp</button>`;
const m=await apiSend("/api/gmail-status",{});const e3=document.getElementById("gmailAutoState");if(e3)e3.innerHTML=m.logged?`<span class="text-green-700 font-bold">● Connected</span>`:`<span class="text-amber-700 font-bold">○ Not connected</span> <button onclick="gmailConnect()" class="underline">Connect Gmail</button>`;}catch(e){}}
async function gmailConnect(){const l=document.getElementById("gmailLog");l.innerHTML=`<div class="p-2 bg-blue-50 rounded text-xs">Opening Gmail… log in inside the Chrome window. Then click Send again.</div>`;await apiSend("/api/gmail-status",{});refreshAutoStatus();}
async function gmailBlast(){const list=audienceFor("mail");const sub=document.getElementById("gmailSub").value;const msg=document.getElementById("gmailBody").value;const log=document.getElementById("gmailLog");
  if(!list.length){log.innerHTML=`<div class="p-2 bg-amber-100 rounded text-xs">No mail IDs in Registry.</div>`;return;}
  log.innerHTML=`<div class="p-2 bg-blue-50 rounded text-xs">Auto-mailing ${list.length} addresses…</div>`;
  const res=await apiSend("/api/gmail-send",{emails:list,subject:sub,message:msg});
  if(res.error&&res.error.includes("NOT_LOGGED_IN")){log.innerHTML=`<div class="p-2 bg-amber-100 rounded text-xs">⚠️ ${res.error} <button onclick="gmailConnect()" class="underline font-bold">Connect now</button></div>`;return;}
  log.innerHTML=(res.results||[]).map(r=>`<div class="text-xs">${r.ok?"✅":"❌"} ${r.to}${r.error?" — "+r.error:""}</div>`).join("")||JSON.stringify(res).slice(0,300);}
async function waBlast(){const list=audienceFor("wa");const msg=document.getElementById("waBody").value;const log=document.getElementById("waLog");
  if(!list.length){log.innerHTML=`<div class="p-2 bg-amber-100 rounded text-xs">No WA numbers in Registry.</div>`;return;}
  log.innerHTML=`<div class="p-2 bg-blue-50 rounded text-xs">Auto-sending to ${list.length} numbers… (Chrome window will work through them)</div>`;
  const res=await apiSend("/api/wa-send",{numbers:list,message:msg});
  if(res.error&&res.error.includes("NOT_LOGGED_IN")){log.innerHTML=`<div class="p-2 bg-amber-100 rounded text-xs">⚠️ ${res.error} <button onclick="waConnect()" class="underline font-bold">Connect now</button></div>`;return;}
  log.innerHTML=(res.results||[]).map(r=>`<div class="text-xs">${r.ok?"✅":"❌"} ${r.to}${r.error?" — "+r.error:""}</div>`).join("")||JSON.stringify(res).slice(0,300);}
function initials(n){return n.split(/\s+/).map(w=>w[0]).slice(0,2).join("").toUpperCase();}
function chPill(i,ch,label,onCls){const on=contacts[i][ch];return `<button onclick="toggleCh(${i},'${ch}')" class="ch-pill ${on?"on "+onCls:"off"}" title="Toggle ${label}"><span class="dot"></span>${label}</button>`;}
function renderContacts(){const el=document.getElementById("contactList");if(!el)return;document.getElementById("cCount").textContent=contacts.length;
el.innerHTML=`<div class="aud-bar"><span>SMS <b>${audienceFor("sms").length}</b></span><span>Call <b>${audienceFor("call").length}</b></span><span>WhatsApp <b>${audienceFor("wa").length}</b></span><span>Mail <b>${audienceFor("mail").length}</b></span></div>`+contacts.map((c,i)=>`
<div class="contact-card">
  <div class="avatar">${initials(c.n||"?")}</div>
  <div class="c-main">
    <div class="c-top"><span class="c-name">${c.n}</span><span class="c-grp">${c.g||""}</span><button onclick="deleteContact(${i})" class="c-del" title="Delete from Registry (all channels)">✕</button></div>
    <div class="c-sub">${c.p} <span class="sep">•</span> ${c.d||""}</div>
    ${(c.waNum||c.em)?`<div class="c-handles">${c.waNum?`<span>WA ${c.waNum}</span>`:""}${c.em?`<span>✉ ${c.em}</span>`:""}</div>`:""}
    <div class="c-channels">${chPill(i,"sms","SMS","c-sms")}${chPill(i,"call","Call","c-call")}${chPill(i,"wa","WhatsApp","c-wa")}${chPill(i,"mail","Mail","c-mail")}</div>
  </div>
</div>`).join("");}
async function apiSend(path,body){try{const r=await fetch(path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});const data=await r.json();if(!r.ok)return {...data,ok:false,error:data.error||`Request failed (HTTP ${r.status})`};return data;}catch(e){return {ok:false,error:`Backend request failed: ${e.message}`};}}
async function mockSend(kind){let numbers=[],msg="";
if(kind.includes("SMS")){numbers=audienceFor("sms");msg=document.getElementById("smsBody").value;}
else if(kind.includes("WhatsApp")){numbers=audienceFor("wa");const w=document.getElementById("waBody");msg=w?w.value:"TN Alert broadcast";}
else{numbers=contacts.map(c=>c.p);msg=kind;}
const res=await apiSend(kind.includes("SMS")?"/api/sms-send":"/api/dispatch",kind.includes("SMS")?{numbers,message:msg,sender:document.getElementById("smsSender").value}:{contactPhones:contacts.map(c=>c.p),channels:["sms","call","whatsapp"],message:msg});
logSms(`${kind} → SMS:${audienceFor("sms").length} Call:${audienceFor("call").length} WA:${audienceFor("wa").length} | backend: ${JSON.stringify(res).slice(0,200)}`);}
async function dispatchToSelected(){const msg=document.getElementById("smsBody")?document.getElementById("smsBody").value:"TN Emergency alert. Help: 1070";const res=await apiSend("/api/dispatch",{contactPhones:contacts.map(c=>c.p),smsNumbers:audienceFor("sms"),callNumbers:audienceFor("call"),emails:audienceFor("mail"),channels:["sms","call","whatsapp","mail"],message:msg,sender:"TNSDMA"});logSms(`Dispatch per-user channels → ${JSON.stringify(res).slice(0,250)}`);alert(res.ok===false?`Dispatch failed: ${res.error||"check Campaign Log"}`:"Dispatched per-user channels (see Campaign Log).");}
function logSms(t){const el=document.getElementById("smsLog"); if(el) el.innerHTML=`<div class="p-2 bg-green-50 rounded">✅ ${new Date().toLocaleTimeString()} — ${t}</div>`+el.innerHTML;}
async function omniCall(){const log=document.getElementById("omniLog");
const typed=(document.getElementById("callNums").value||"").split(",").map(s=>s.trim()).filter(Boolean);
const nums=typed.length?typed:audienceFor("call");
const res=await apiSend("/api/omni-call",{numbers:nums,message:document.getElementById("omniMsg").value,agentId:document.getElementById("omniAgent").value||"288218"});
log.innerHTML=`<div class="p-2 ${res.ok?"bg-green-100":"bg-amber-100"} rounded text-xs">Agent 288218 → ${nums.length} number(s) ${typed.length?"(typed — Registry untouched)":"(call-opted Registry)"}<br/>Backend: ${JSON.stringify(res).slice(0,300)}<br/>Numbers: ${nums.join(", ")}</div>`;}

// ---- Admin: live user locations (from signup, updated while user app open)
let liveMap, liveLayer;
let liveSelfWatch=null;
let liveSelfInterval=null;
let liveSelfSharing=false;
async function setLiveSelfSharing(enabled){
  if(!localStorage.getItem('tn_token'))return false;
  const r=await fetch('/api/location-sharing',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:localStorage.getItem('tn_token'),enabled})});
  const j=await r.json();return j.ok&&j.enabled===enabled;
}
function pushLiveSelfLocation(p){
  if(!liveSelfSharing)return;
  fetch('/api/location',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:localStorage.getItem('tn_token'),lat:+p.coords.latitude.toFixed(6),lng:+p.coords.longitude.toFixed(6)})}).catch(()=>{});
}
async function startLiveSelfLocation(){
  if(!navigator.geolocation)return;
  await ensureAdminSession();
  liveSelfSharing=await setLiveSelfSharing(true);
  if(!liveSelfSharing)return;
  const success=(p)=>pushLiveSelfLocation(p);
  const failure=()=>{liveSelfSharing=false;setLiveSelfSharing(false).catch(()=>{});};
  liveSelfWatch=navigator.geolocation.watchPosition(success,failure,{enableHighAccuracy:true});
  liveSelfInterval=setInterval(()=>navigator.geolocation.getCurrentPosition(success,failure,{enableHighAccuracy:true}),15000);
}
async function stopLiveSelfLocation(){
  if(liveSelfWatch!==null&&navigator.geolocation)navigator.geolocation.clearWatch(liveSelfWatch);
  if(liveSelfInterval!==null)clearInterval(liveSelfInterval);
  liveSelfWatch=null;liveSelfInterval=null;liveSelfSharing=false;
  await setLiveSelfSharing(false);
  await pollLiveUsers();
}
function initLiveMap(){if(liveMap){liveMap.invalidateSize();return;}liveMap=L.map("liveusermap").setView([11.5,78.8],7);
L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{attribution:"© OSM"}).addTo(liveMap);liveLayer=L.layerGroup().addTo(liveMap);}
async function pollLiveUsers(){try{
const r=await fetch("/api/users?token="+localStorage.getItem('tn_token'));const j=await r.json();if(!j.ok)return;
document.getElementById("liveUserTotal").textContent=j.users.length;
const badge=document.getElementById("liveUserCount");if(badge)badge.textContent=j.users.length;
if(liveLayer){liveLayer.clearLayers();j.users.forEach(u=>{if(u.lat&&u.lng){const fresh=Date.now()-u.lastSeen<60000;
L.circleMarker([u.lat,u.lng],{radius:8,color:fresh?"#15803D":"#94A3B8",fillColor:fresh?"#16A34A":"#94A3B8",fillOpacity:.85}).bindPopup(`<b>${u.name}</b><br>${u.phone}<br>${u.email}<br><span style="font-size:11px">last seen ${new Date(u.lastSeen).toLocaleTimeString()}</span>`).addTo(liveLayer);}});}
document.getElementById("liveUserList").innerHTML=j.users.length?j.users.map(u=>{const fresh=u.locationSharing !== false && u.lat&&Date.now()-u.lastSeen<60000;
return `<div class="border rounded-lg p-2"><div class="flex items-center gap-2"><span class="w-2.5 h-2.5 rounded-full ${fresh?"bg-green-500":"bg-slate-300"}"></span><b>${u.name}</b><span class="ml-auto text-[11px] text-slate-500">${fresh?"LIVE":"stale"}</span></div>
<div class="text-xs text-slate-600 mt-1">${u.phone} • ${u.email}</div>
<div class="text-[11px] font-mono text-slate-500">${u.lat??"—"}, ${u.lng??"—"} • since ${new Date(u.created).toLocaleDateString()}</div></div>`;}).join(""):'<div class="text-xs text-slate-400">No users signed up yet. Share login.html link.</div>';
}catch(e){}}
setInterval(()=>{if(!document.getElementById("tab-liveusers").classList.contains("hidden"))pollLiveUsers();},10000);

// tabs
function syncPrototypeNotice(t){const notice=document.getElementById("prototypeNotice");if(!notice)return;notice.classList.remove("hidden");notice.open=t=== "overview";}
function showTab(t){const leavingLive=t!=="liveusers"&&!document.getElementById("tab-liveusers").classList.contains("hidden");document.querySelectorAll(".tab").forEach(s=>s.classList.add("hidden")); document.getElementById("tab-"+t).classList.remove("hidden"); document.querySelectorAll("#sidenav .navbtn").forEach(b=>{const on=b.dataset.tab===t;b.classList.toggle("nav-active",on);b.classList.toggle("active",on);}); document.querySelectorAll("#mobilenav button").forEach(b=>b.classList.toggle("mob-active",b.dataset.tab===t));syncPrototypeNotice(t); if(t==="map"){setTimeout(initMap,100);} if(t==="liveusers"){setTimeout(()=>{initLiveMap();startLiveSelfLocation();pollLiveUsers();},100);}else if(leavingLive){stopLiveSelfLocation();} window.scrollTo(0,0);}
document.querySelectorAll(".navbtn").forEach(b=>b.onclick=()=>showTab(b.dataset.tab));
(function(){const m=document.getElementById("mobilenav");if(m&&!m.children.length){const items=[["overview","Overview"],["inbox","Inbox"],["priority","Priority"],["map","Map"],["liveusers","Users"],["outreach-sms","SMS"],["outreach-call","Call"],["outreach-wa","WA & Mail"],["combined","Combined"],["contacts","Contacts"],["analytics","Reports"]];m.innerHTML=items.map(([t,l])=>`<button data-tab="${t}">${l}</button>`).join("");m.querySelectorAll("button").forEach(b=>b.onclick=()=>showTab(b.dataset.tab));}})();
document.getElementById("filterChannel").onchange=render; document.getElementById("filterDup").onchange=render;

// charts
let ch1,ch2,ch3;
function drawCharts(uniq){
  const needs={}; uniq.forEach(m=>needs[m.need]=(needs[m.need]||0)+1);
  const chans={}; uniq.forEach(m=>chans[m.channel]=(chans[m.channel]||0)+1);
  const dists={}; uniq.forEach(m=>dists[m.district]=(dists[m.district]||0)+1);
  if(ch1)ch1.destroy(); if(ch2)ch2.destroy(); if(ch3)ch3.destroy();
  ch1=new Chart(document.getElementById("needChart"),{type:"bar",data:{labels:Object.keys(needs),datasets:[{data:Object.values(needs),backgroundColor:"#0B2C5C"}]},options:{plugins:{legend:{display:false}}}});
  ch2=new Chart(document.getElementById("chanChart"),{type:"doughnut",data:{labels:Object.keys(chans),datasets:[{data:Object.values(chans)}]}});
  const dc=document.getElementById("distChart"); if(dc) ch3=new Chart(dc,{type:"bar",data:{labels:Object.keys(dists),datasets:[{data:Object.values(dists),backgroundColor:"#b91c1c"}]},options:{indexAxis:"y",plugins:{legend:{display:false}}}});
}

// map
let map, layer;
function initMap(){ if(map){map.invalidateSize();return;} map=L.map("tnmap").setView([11.1,78.6],7); L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{attribution:"© OSM"}).addTo(map); layer=L.layerGroup().addTo(map); plotMap(messages.filter(m=>m.dups>=0));}
function plotMap(uniq){ if(!map||!layer) return; layer.clearLayers(); uniq.forEach(m=>{const c=DISTRICTS[m.district]||[11,78]; const col=m.score>=80?"red":m.score>=60?"orange":m.score>=40?"gold":"green"; L.circleMarker([c[0]+(Math.random()-.5)*.15,c[1]+(Math.random()-.5)*.15],{radius:6+Math.min(8,m.dups*2),color:col,fillColor:col,fillOpacity:.7}).bindPopup(`<b>${m.district}</b> [${m.prio} ${m.score}]<br>${m.need}: ${m.text}<br><button onclick="act('${m.id}','Dispatched')">Dispatch</button>`).addTo(layer);});}

// clock
setInterval(()=>{document.getElementById("clock").textContent=new Date().toLocaleTimeString("en-IN",{timeZone:"Asia/Kolkata"});},1000);
processRaw(); render(); combSyncUI(); refreshAutoStatus(); syncPrototypeNotice("overview");
