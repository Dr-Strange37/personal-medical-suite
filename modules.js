(()=>{
"use strict";
const DB_NAME="PersonalMedicalSuite", DB_VERSION=8;
const SW_CACHE_NAME="medical-suite-v174";
let lastAppointmentNotice="";
let ready=false, activePatient=null, signalDbReady;
const dbReady=new Promise(resolve=>{signalDbReady=resolve});
const $=id=>document.getElementById(id);
const today=()=>new Date().toISOString().slice(0,10);
const esc=s=>String(s??"");
function node(tag,cls,text){const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=esc(text);return n}
function btn(label,cls,fn){const b=node("button",cls||"small-btn",label);b.type="button";b.addEventListener("click",fn);return b}
function field(label,id,type="text",placeholder=""){const wrap=node("div","field");const l=node("label","",label);l.htmlFor=id;const input=node(type==="textarea"?"textarea":"input");input.id=id;input.placeholder=placeholder;if(type!=="textarea")input.type=type;wrap.append(l,input);return wrap}
function selectField(label,id,options){const wrap=node("div","field");const l=node("label","",label);l.htmlFor=id;const s=node("select");s.id=id;options.forEach(([v,t])=>{const o=node("option","",t);o.value=v;s.append(o)});wrap.append(l,s);return wrap}
function panel(title,subtitle){const c=node("div","card");const h=node("div","card-head");h.append(node("h3","",title),node("span","subtle",subtitle||""));c.append(h);return c}
function msg(box,text){let m=box.querySelector(".notice");if(!m){m=node("div","notice");box.append(m)}m.textContent=text}
function getAll(store){return new Promise((resolve,reject)=>{const tx=db.transaction(store,"readonly");const r=tx.objectStore(store).getAll();r.onsuccess=()=>resolve(r.result||[]);r.onerror=()=>reject(r.error)})}
function save(store,value){return new Promise((resolve,reject)=>{const tx=db.transaction(store,"readwrite");const s=tx.objectStore(store);let r=value.id===undefined?s.add(value):s.put(value);r.onsuccess=()=>{value.id=r.result;};tx.oncomplete=()=>resolve(value);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||new Error("Transaction aborted"))})}
function remove(store,id){return new Promise((resolve,reject)=>{const tx=db.transaction(store,"readwrite");tx.objectStore(store).delete(id);tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error)})}

function countStore(name){return new Promise((resolve,reject)=>{const tx=db.transaction(name,"readonly");const r=tx.objectStore(name).count();r.onsuccess=()=>resolve(r.result||0);r.onerror=()=>reject(r.error)})}
function getMeta(key){return new Promise((resolve,reject)=>{const tx=db.transaction("appMeta","readonly");const r=tx.objectStore("appMeta").get(key);r.onsuccess=()=>resolve(r.result||null);r.onerror=()=>reject(r.error)})}
function setMeta(value){return new Promise((resolve,reject)=>{const tx=db.transaction("appMeta","readwrite");tx.objectStore("appMeta").put(value);tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||new Error("Metadata write aborted"))})}
function putCatalogueBatch(records){return new Promise((resolve,reject)=>{const tx=db.transaction("medicineCatalogue","readwrite");const st=tx.objectStore("medicineCatalogue");records.forEach(r=>st.put(r));tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||new Error("Catalogue write aborted"))})}
function findCatalogue(query,system,limit=50){return new Promise((resolve,reject)=>{const q=String(query||"").trim().toLowerCase();if(!q){resolve([]);return}const first=q.split(/\s+/)[0];const tx=db.transaction("medicineCatalogue","readonly");const idx=tx.objectStore("medicineCatalogue").index("searchTerms");const req=idx.openCursor(IDBKeyRange.bound(first,first+"\uffff"));const out=[],seen=new Set();req.onsuccess=()=>{const c=req.result;if(!c||out.length>=limit){resolve(out);return}const r=c.value;if(!seen.has(r.recordKey)){seen.add(r.recordKey);if((system==="all"||r.system===system)&&r.searchText.includes(q))out.push(r)}c.continue()};req.onerror=()=>reject(req.error)})}
function normalizeCatalogueRecord(row,system){
 const brand=String(row["Brand Name"]||"").trim();
 const generic=String(row["Generic Name"]||row["Generic Name and Strength"]||"").trim();
 const strength=String(row["Strength"]||"").trim();
 const form=String(row["Dosage Description"]||row["Dosages"]||"").trim();
 const manufacturer=String(row["Name of the Pharmaceutical"]||"").trim();
 const dar=String(row["DAR"]||"").trim();
 const rawPrice=String(row["Retail Price(TK.)"]||"").trim();
 const parsedPrice=Number(rawPrice.replace(/,/g,""));
 const priceBDT=Number.isFinite(parsedPrice)&&parsedPrice>0?parsedPrice:null;
 const systemNames={allopathic:"Allopathic",ayurvedic:"Ayurvedic",herbal:"Herbal",homeopathic_and_biochemic:"Homeopathic / Biochemic",unani:"Unani"};
 const recordKey=system+"|"+(dar||[brand,generic,strength,form,manufacturer].join("|"));
 const useFor=String(row["Use for"]||"").trim();
 const fields=[brand,generic,strength,form,manufacturer,dar,useFor].filter(Boolean);
 const searchTerms=Array.from(new Set(fields.flatMap(x=>{const v=x.toLowerCase().trim();return [v,...v.split(/\s+/)]})));
 return {recordKey,system,systemName:systemNames[system]||system,brand,generic,strength,form,manufacturer,dar,priceBDT,priceRaw:rawPrice,useFor,searchTerms,searchText:fields.join(" ").toLowerCase(),source:"BDMedData / DGDA",snapshotDate:"2025-12"};
}
async function importMedicineCatalogue(status,button){
 button.disabled=true;button.textContent="Starting import…";status.setAttribute("role","status");status.textContent="Connecting to the Bangladesh medicine dataset…";
 try{
  const base="./data/bangladesh-medicines/";
  const mr=await fetch(base+"manifest.json");
  if(!mr.ok)throw Error("Dataset manifest could not be downloaded (HTTP "+mr.status+")");
  const manifest=await mr.json();
  let cache=null;try{if(window.caches)cache=await caches.open(SW_CACHE_NAME)}catch(cacheError){console.warn("Offline dataset cache unavailable",cacheError)}
  if(cache)try{await cache.put(new URL(base+"manifest.json",location.href).href,mr.clone())}catch(cacheError){console.warn("Manifest cache skipped",cacheError)}
  let processed=0;
  for(const group of manifest.systems){
   for(const file of group.files){
    const url=base+file;
    const response=await fetch(url);
    if(!response.ok)throw Error(file+" could not be downloaded (HTTP "+response.status+")");
    if(cache)try{await cache.put(new URL(url,location.href).href,response.clone())}catch(cacheError){console.warn("Dataset chunk cache skipped",cacheError)}
    const rows=await response.json();
    const records=rows.map(row=>normalizeCatalogueRecord(row,group.key));
    await putCatalogueBatch(records);
    processed+=records.length;
    status.textContent="Imported "+processed.toLocaleString()+" / "+manifest.totalRecords.toLocaleString()+" medicine records…";
   }
  }
  if(processed!==manifest.totalRecords)throw Error("Record count mismatch: expected "+manifest.totalRecords+", received "+processed);
  await setMeta({key:"medicineCatalogueImport",count:processed,snapshotDate:manifest.snapshotDate,importedAt:new Date().toISOString(),dataset:manifest.dataset});
  status.textContent="Complete: "+processed.toLocaleString()+" records imported. Snapshot: "+manifest.snapshotDate+".";
 }catch(error){
  const n=await countStore("medicineCatalogue").catch(()=>0);
  status.textContent="Import incomplete ("+n.toLocaleString()+" records saved). You can safely run it again; existing patient records are not affected. "+(error.message||error);
 }finally{
  button.disabled=false;button.textContent="Download / re-import medicine catalogue";
 }
}
function makeList(container,items,empty,render){container.replaceChildren();if(!items.length){container.append(node("div","empty",empty));return}items.forEach(item=>container.append(render(item)))}
async function patientsOptions(selectId,selected){const s=$(selectId);s.replaceChildren();const first=node("option","","Select patient");first.value="";s.append(first);const patients=await getAll("patients");patients.sort((a,b)=>String(a.name).localeCompare(String(b.name)));patients.forEach(p=>{const o=node("option","",p.name+" · #"+p.id);o.value=p.id;if(String(p.id)===String(selected))o.selected=true;s.append(o)})}
function cardRow(title,meta,actions=[]){const row=node("div","patient-row");const left=node("div");left.append(node("div","patient-name",title),node("div","patient-meta",meta));const right=node("div","patient-actions");actions.forEach(a=>right.append(a));row.append(left,right);return row}
function setupSection(id,title,subtitle){const s=$(id);s.replaceChildren();const toolbar=node("div","toolbar");toolbar.append(node("span","subtle",subtitle||"Stored locally"));s.append(toolbar);return s}
function addGrid(form,items){const g=node("div","form-grid");items.forEach(x=>g.append(x));form.append(g)}
function formBox(parent,title,subtitle,fields,onSave){const c=panel(title,subtitle);const f=node("form");const g=node("div","clinical-grid");fields.forEach(x=>g.append(x));f.append(g);const actions=node("div","form-actions");const submit=node("button","primary","Save");submit.type="submit";actions.append(submit);const cancel=btn("Clear","secondary",()=>f.reset());actions.append(cancel);f.append(actions);f.addEventListener("submit",async e=>{e.preventDefault();try{await onSave(f);f.reset();await renderAll();}catch(err){msg(c,"Could not save: "+(err.message||"database error"))}});c.append(f);parent.append(c);return f}
async function renderAppointments(){
 const s=setupSection("appointments","Appointments & Serial Queue","Daily chamber appointments, serial numbers and patient arrival workflow");
 const patients=await getAll("patients");
 const profile=await getMeta("practiceProfile");
 const chamberData=await getMeta("chamberProfiles");
 const chamberProfiles=Array.isArray(chamberData?.profiles)?chamberData.profiles:[];
 const chamberDefault=chamberProfiles.find(x=>x.isDefault)?.name||profile?.chamber||"Main Chamber";
 const formCard=panel("Book a patient serial","Choose a registered patient and date. Serial is assigned automatically for each chamber and date.");
 const form=node("form");const grid=node("div","clinical-grid");
 const searchWrap=node("div","field full");searchWrap.append(node("label","","Find patient by name, mobile, registration number or ID"));
 const patientSearch=node("input","search");patientSearch.placeholder="Search patient…";patientSearch.style.width="100%";searchWrap.append(patientSearch);grid.append(searchWrap);
 const patientSelect=node("select");patientSelect.id="aPatient";patientSelect.style.width="100%";patientSelect.style.padding="12px";patientSelect.style.background="var(--panel2)";patientSelect.style.color="var(--text)";patientSelect.style.border="1px solid var(--line)";patientSelect.style.borderRadius="9px";
 const patientField=node("div","field");patientField.append(node("label","","Patient *"),patientSelect);grid.append(patientField);
 const dateField=field("Appointment date *","aDate","date");grid.append(dateField);
 const timeField=field("Preferred time","aTime","time");grid.append(timeField);
 const chamberField=field("Chamber / location","aChamber");const chamberInput=chamberField.querySelector("input");const chamberList=node("datalist");chamberList.id="chamberChoices";chamberProfiles.forEach(p=>{const option=node("option");option.value=p.name;chamberList.append(option)});chamberInput.setAttribute("list","chamberChoices");chamberField.append(chamberList);grid.append(chamberField);
 const typeField=selectField("Visit type","aVisitType",[["new","New consultation"],["followup","Follow-up"],["report","Report review"],["procedure","Procedure / other"]]);grid.append(typeField);
 const reasonField=field("Department / reason","aReason","text","e.g. Paediatrics, fever, review");grid.append(reasonField);
 const statusField=selectField("Initial status","aStatus",[["scheduled","Scheduled"],["arrived","Arrived"]]);grid.append(statusField);
 form.append(grid);
 const actions=node("div","form-actions");const saveBtn=node("button","primary","Assign serial & save");saveBtn.type="submit";actions.append(saveBtn);form.append(actions);
 const formNotice=node("div","notice",lastAppointmentNotice||"Serial number will be generated automatically.");lastAppointmentNotice="";form.append(formNotice);formCard.append(form);s.append(formCard);
 const fillPatients=(q="")=>{const current=patientSelect.value;patientSelect.replaceChildren();const first=node("option","","Select patient");first.value="";patientSelect.append(first);patients.filter(p=>[p.name,p.phone,p.address,p.regNo,p.id].join(" ").toLowerCase().includes(q.toLowerCase())).sort((a,b)=>String(a.name||"").localeCompare(String(b.name||""))).forEach(p=>{const o=node("option","",(p.name||"Unnamed")+" · "+(p.regNo||"SHF-"+new Date(p.createdAt||Date.now()).getFullYear()+"-"+String(p.id).padStart(6,"0"))+(p.phone?" · "+p.phone:""));o.value=p.id;patientSelect.append(o)});if([...patientSelect.options].some(o=>o.value===current))patientSelect.value=current};
 fillPatients();patientSearch.addEventListener("input",()=>fillPatients(patientSearch.value));
 $("aDate").value=today();$("aChamber").value=chamberDefault;
 form.addEventListener("submit",async e=>{e.preventDefault();const patientId=Number(patientSelect.value),date=$("aDate").value,chamber=$("aChamber").value.trim()||"Main Chamber";if(!patientId||!date){formNotice.textContent="Select a patient and appointment date.";return}
 try{const current=await getAll("appointments");const same=current.filter(x=>x.date===date&&(x.chamber||"Main Chamber")===chamber);const serial=same.reduce((max,x)=>Math.max(max,Number(x.serialNo)||0),0)+1;const patient=patients.find(p=>Number(p.id)===patientId);const item={patientId,date,time:$("aTime").value,chamber,visitType:$("aVisitType").value,status:$("aStatus").value,reason:$("aReason").value.trim(),serialNo:serial,serialLabel:String(serial).padStart(2,"0"),patientName:patient?.name||"",patientRegNo:patient?.regNo||"",createdAt:new Date().toISOString()};await save("appointments",item);form.reset();$("aDate").value=today();$("aChamber").value=chamberDefault;fillPatients();lastAppointmentNotice="Serial "+item.serialLabel+" assigned successfully.";await renderAll()}catch(error){formNotice.textContent="Could not save appointment: "+error.message}
 });
 const queue=panel("Today's chamber queue","Live status board · mark arrival, complete or cancel");const queueTools=node("div","toolbar");const dateFilter=node("input");dateFilter.type="date";dateFilter.value=today();dateFilter.className="search";dateFilter.style.width="min(100%, 170px)";dateFilter.style.minWidth="0";dateFilter.style.maxWidth="100%";dateFilter.style.flex="0 1 170px";const chamberFilter=node("input");chamberFilter.className="search";chamberFilter.placeholder="Filter chamber";chamberFilter.value=chamberDefault;chamberFilter.style.width="min(100%,220px)";queueTools.append(dateFilter,chamberFilter);queue.append(queueTools);const queueStats=node("div","stats");const queueList=node("div","");queue.append(queueStats,queueList);s.append(queue);
 const history=panel("Appointment history","Search and review all booked serials");const historySearch=node("input","search");historySearch.placeholder="Search patient, mobile, registration or reason";historySearch.style.width="100%";history.append(historySearch);const historyList=node("div","");history.append(historyList);s.append(history);
 const patientMap=new Map(patients.map(p=>[String(p.id),p]));
 const printToken=a=>{const p=patientMap.get(String(a.patientId))||{};const w=window.open("","_blank");if(!w){alert("Allow pop-ups to print the serial token.");return}const esc=v=>String(v??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));w.document.write("<!doctype html><html><head><meta charset='utf-8'><title>Shifa serial token</title><style>body{font:16px Arial;padding:24px;color:#111}.token{max-width:420px;margin:auto;border:2px dashed #555;padding:24px;text-align:center}.number{font-size:54px;font-weight:800;margin:12px}.muted{font-size:13px}</style></head><body><div class='token'><h2>Shifa</h2><div>Appointment Serial</div><div class='number'>"+esc(a.serialLabel||a.serialNo||"—")+"</div><h3>"+esc(p.name||a.patientName||"Patient")+"</h3><div>"+esc(a.date)+" · "+esc(a.time||"Time not set")+"</div><div>"+esc(a.chamber||"Main Chamber")+"</div><p class='muted'>"+esc(a.reason||"Consultation")+"</p><div class='muted'>Registration: "+esc(p.regNo||a.patientRegNo||"—")+"</div></div><script>window.onload=()=>window.print()<\/script></body></html>");w.document.close()};
 const drawQueue=async()=>{const all=await getAll("appointments");const chosen=all.filter(a=>a.date===dateFilter.value&&(!chamberFilter.value.trim()||(a.chamber||"Main Chamber").toLowerCase().includes(chamberFilter.value.trim().toLowerCase()))).sort((a,b)=>(Number(a.serialNo)||99999)-(Number(b.serialNo)||99999));const arrived=chosen.filter(a=>a.status==="arrived").length,scheduled=chosen.filter(a=>a.status==="scheduled").length,completed=chosen.filter(a=>a.status==="completed").length;queueStats.replaceChildren();[[ "Total",chosen.length],["Waiting",scheduled],["Arrived",arrived],["Completed",completed]].forEach(([label,value])=>{const c=node("div","stat");c.append(node("div","stat-top",""+label),node("div","stat-number",""+value));queueStats.append(c)});makeList(queueList,chosen,"No serials booked for this date / chamber.",a=>{const p=patientMap.get(String(a.patientId))||{};const actions=[btn("Print token","small-btn",()=>printToken(a))];if(a.status==="scheduled")actions.push(btn("Mark arrived","small-btn",async()=>{a.status="arrived";a.arrivedAt=new Date().toISOString();await save("appointments",a);await drawQueue();await updateDashboard()}));if(a.status==="arrived")actions.push(btn("Complete","small-btn",async()=>{a.status="completed";a.completedAt=new Date().toISOString();await save("appointments",a);await drawQueue();await updateDashboard()}));if(!["completed","cancelled"].includes(a.status))actions.push(btn("Cancel","small-btn danger-btn",async()=>{if(confirm("Cancel this serial?")){a.status="cancelled";await save("appointments",a);await drawQueue();await updateDashboard()}}));return cardRow("Serial "+(a.serialLabel||a.serialNo||"—")+" · "+(p.name||a.patientName||"Unknown patient"),[p.regNo||a.patientRegNo||"No registration no.",p.phone||"",a.time||"Time not set",a.visitType||"new",a.reason||"",a.status||"scheduled"].filter(Boolean).join(" · "),actions)})};
 const drawHistory=async()=>{const all=await getAll("appointments");const q=historySearch.value.trim().toLowerCase();const filtered=all.filter(a=>{const p=patientMap.get(String(a.patientId))||{};return [p.name,p.phone,p.address,p.regNo,p.id,a.reason,a.chamber,a.date,a.serialNo].join(" ").toLowerCase().includes(q)}).sort((a,b)=>(b.date+" "+(b.time||"")).localeCompare(a.date+" "+(a.time||"")));makeList(historyList,filtered,"No appointment history found.",a=>{const p=patientMap.get(String(a.patientId))||{};return cardRow((p.name||a.patientName||"Patient")+" · "+a.date,"Serial "+(a.serialLabel||a.serialNo||"—")+" · "+(a.chamber||"Main Chamber")+" · "+(a.time||"Time not set")+" · "+(a.status||"scheduled"),[btn("Print","small-btn",()=>printToken(a)),btn("Delete","small-btn danger-btn",async()=>{if(confirm("Delete this appointment record?")){await remove("appointments",a.id);await drawHistory();await drawQueue();await updateDashboard()}})])})};
 dateFilter.addEventListener("change",drawQueue);chamberFilter.addEventListener("input",()=>{clearTimeout(window.__shifaQueueTimer);window.__shifaQueueTimer=setTimeout(drawQueue,180)});historySearch.addEventListener("input",()=>drawHistory().catch(e=>msg(history,e.message)));
 await drawQueue();await drawHistory();
}
async function renderFollowups(){
 const s=setupSection("followups","Follow-ups","Track review dates and pending follow-up plans");
 const formWrap=node("div");s.append(formWrap);
 formBox(formWrap,"Add follow-up","Set a review date and plan",[selectField("Patient *","fPatient",[]),field("Due date *","fDate","date"),field("Reason / diagnosis","fReason"),field("Plan / instructions","fPlan","textarea")],async()=>{if(!$("fPatient").value||!$("fDate").value)throw Error("Patient and due date are required");await save("followups",{patientId:Number($("fPatient").value),dueDate:$("fDate").value,reason:$("fReason").value,plan:$("fPlan").value,status:"pending",createdAt:new Date().toISOString()})});
 await patientsOptions("fPatient");$("fDate").value=today();
 const list=panel("Follow-up tracker","Pending and completed");const items=(await getAll("followups")).sort((a,b)=>a.dueDate.localeCompare(b.dueDate));const ps=await getAll("patients");const names=new Map(ps.map(p=>[String(p.id),p.name]));
 makeList(list,items,"No follow-ups recorded.",x=>cardRow((names.get(String(x.patientId))||"Unknown patient")+" · "+x.dueDate,(x.status||"pending")+" · "+(x.reason||"Review")+" · "+(x.plan||""),[btn(x.status==="completed"?"Reopen":"Mark done","small-btn",async()=>{x.status=x.status==="completed"?"pending":"completed";await save("followups",x);await renderAll()}),btn("Delete","small-btn danger-btn",async()=>{if(confirm("Delete this follow-up?")){await remove("followups",x.id);await renderAll()}})]));
 s.append(list)
}
function prescriptionItemRow(onRemove){
 const wrap=node("div","card");wrap.style.marginTop="10px";wrap.style.padding="12px";
 const head=node("div","card-head");head.append(node("strong","","Medicine"));
 const removeBtn=btn("Remove","small-btn danger-btn",()=>{onRemove(wrap)});head.append(removeBtn);wrap.append(head);
 const grid=node("div","clinical-grid");
 const makeInput=(label,key,placeholder)=>{const w=node("div","field");const l=node("label","",label);const input=node("input");input.placeholder=placeholder||label;input.dataset.rx=key;w.append(l,input);grid.append(w);return input};
 const makeSelect=(label,key,options)=>{const w=node("div","field");w.append(node("label","",label));const sel=node("select");sel.dataset.rx=key;options.forEach(v=>{const o=node("option","",v);o.value=v;sel.append(o)});w.append(sel);grid.append(w);return sel};
 const medicineType=makeSelect("Type","type",["Tablet","Capsule","Syrup","Suspension","Injection","Drop","Cream","Ointment","Inhaler","Suppository","Other"]);
 const medicine=makeInput("Brand Name / Generic","medicine","Search brand or generic name");
 const generic=makeInput("Generic name","generic","Generic name");
 const strength=makeInput("Strength","strength","e.g. 500 mg");
 const form=makeInput("Dosage form","form","Tablet / capsule / syrup");
 const manufacturer=makeInput("Manufacturer","manufacturer","Company name");
 const dose=makeInput("Dose","dose","e.g. 1 tablet");
 const route=makeInput("Route","route","Oral / IV / topical");
 const frequency=makeInput("Frequency","frequency","e.g. 1+0+1");
 const duration=makeInput("Duration","duration","e.g. 5 days");
 const instruction=makeInput("Special instruction","instructions","Before/after food etc.");
 const doseTiming=makeSelect("Food timing","foodTiming",["—","Before food","After food","With food","At bedtime","Empty stomach"]);
 const suggestions=node("div","");suggestions.style.gridColumn="1 / -1";grid.append(suggestions);wrap.append(grid);
 let timer;
 medicine.addEventListener("input",()=>{
  clearTimeout(timer);const q=medicine.value.trim();suggestions.replaceChildren();
  if(q.length<2)return;
  timer=setTimeout(async()=>{
   try{
    const found=await findCatalogue(q,"all",8);suggestions.replaceChildren();
    found.forEach(m=>{
     const label=[m.brand||m.generic,m.generic,m.strength,m.form,m.manufacturer].filter(Boolean).join(" · ");
     const pick=btn(label,"small-btn",()=>{
      medicine.value=m.brand||m.generic||"";
      if(!generic.value)generic.value=m.generic||"";
      if(!strength.value)strength.value=m.strength||"";
      if(!form.value)form.value=m.form||"";
      if(!manufacturer.value)manufacturer.value=m.manufacturer||"";
      suggestions.replaceChildren();
     });
     pick.style.display="block";pick.style.width="100%";pick.style.textAlign="left";pick.style.marginTop="4px";suggestions.append(pick);
    });
    if(!found.length)suggestions.append(node("span","subtle","No catalogue match. You can still enter the medicine manually."));
   }catch(error){suggestions.append(node("span","notice","Medicine search unavailable: "+error.message))}
  },180);
 });
 wrap._read=()=>{const out={};wrap.querySelectorAll("input[data-rx],select[data-rx]").forEach(i=>out[i.dataset.rx]=i.value.trim());return out};
 return wrap;
}
async function renderPrescriptions(){
 const section=$("prescriptions");
 if(!section)return;
 let frame=$("prescriptionDeskFrame");
 if(!frame){
  frame=node("iframe","");
  frame.id="prescriptionDeskFrame";
  frame.title="প্রেসক্রিপশন ডেস্ক";
  frame.src="./prescription-desk.html?v=101";
  frame.loading="eager";
  frame.style.cssText="display:block;width:100%;height:calc(100vh - 90px);min-height:850px;border:0;background:transparent";
  section.replaceChildren(frame);
 }
}

async function renderPayments(){
 const s=setupSection("payments","Payments & Visit Ledger","Track consultation fees and patient payment history");
 const patients=await getAll("patients");const appointments=await getAll("appointments");
 const c=panel("Record a payment","Optional link to a booked appointment or serial");const f=node("form");const g=node("div","clinical-grid");
 const patientWrap=selectField("Patient *","payPatient",[]);g.append(patientWrap);
 const dateWrap=field("Payment date *","payDate","date");g.append(dateWrap);
 const amountWrap=field("Amount (BDT) *","payAmount","number","e.g. 500");g.append(amountWrap);
 const methodWrap=selectField("Payment method","payMethod",[["cash","Cash"],["bkash","bKash"],["nagad","Nagad"],["rocket","Rocket"],["card","Card"],["bank","Bank transfer"],["other","Other"]]);g.append(methodWrap);
 const statusWrap=selectField("Payment status","payStatus",[["paid","Paid"],["unpaid","Unpaid"],["refunded","Refunded"]]);g.append(statusWrap);
 const appointmentWrap=selectField("Related appointment / serial","payAppointment",[["","No linked appointment"]]);g.append(appointmentWrap);
 const noteWrap=field("Note / reference","payNote","text","Transaction ID or brief note");g.append(noteWrap);
 f.append(g);const actions=node("div","form-actions");const submit=node("button","primary","Save payment record");submit.type="submit";actions.append(submit);f.append(actions);const notice=node("div","notice","Payment records are stored locally on this device.");f.append(notice);c.append(f);s.append(c);
 await patientsOptions("payPatient");$("payDate").value=today();
 const updateAppointments=()=>{const pid=$("payPatient").value;appointmentWrap.querySelector("select").replaceChildren();const none=node("option","","No linked appointment");none.value="";appointmentWrap.querySelector("select").append(none);appointments.filter(a=>String(a.patientId)===String(pid)).sort((a,b)=>(b.date||"").localeCompare(a.date||"")).forEach(a=>{const o=node("option","","Serial "+(a.serialLabel||a.serialNo||"—")+" · "+a.date+" · "+(a.chamber||"Main Chamber"));o.value=a.id;appointmentWrap.querySelector("select").append(o)})};$("payPatient").addEventListener("change",updateAppointments);
 f.addEventListener("submit",async e=>{e.preventDefault();const patientId=Number($("payPatient").value),amount=Number($("payAmount").value);if(!patientId||!$("payDate").value||!$("payAmount").value.trim()||!Number.isFinite(amount)||amount<0){notice.textContent="Select a patient, date and valid amount.";return}const appointmentId=Number(appointmentWrap.querySelector("select").value)||null;const patient=patients.find(p=>Number(p.id)===patientId);try{await save("payments",{patientId,date:$("payDate").value,amount,method:$("payMethod").value,status:$("payStatus").value,appointmentId,note:$("payNote").value.trim(),patientName:patient?.name||"",createdAt:new Date().toISOString()});f.reset();$("payDate").value=today();updateAppointments();notice.textContent="Payment record saved.";await renderAll()}catch(error){notice.textContent="Could not save payment: "+error.message}});
 const history=panel("Payment history","Patient-wise consultation and payment ledger");const search=node("input","search");search.placeholder="Search patient, mobile, date or transaction reference";search.style.width="100%";history.append(search);const stats=node("div","stats");history.append(stats);const list=node("div","");history.append(list);s.append(history);
 const draw=async()=>{const all=await getAll("payments");const q=search.value.trim().toLowerCase();const filtered=all.filter(x=>{const p=patients.find(v=>String(v.id)===String(x.patientId))||{};return [p.name,p.phone,p.regNo,p.id,x.date,x.note,x.method,x.status].join(" ").toLowerCase().includes(q)}).sort((a,b)=>(b.date||"").localeCompare(a.date||""));const paid=all.filter(x=>x.status==="paid").reduce((n,x)=>n+(Number(x.amount)||0),0);const due=all.filter(x=>x.status==="unpaid").reduce((n,x)=>n+(Number(x.amount)||0),0);stats.replaceChildren();[["Total records",all.length],["Collected", "৳"+paid.toLocaleString("en-BD")],["Unpaid", "৳"+due.toLocaleString("en-BD")]].forEach(([label,value])=>{const box=node("div","stat");box.append(node("div","stat-top",label),node("div","stat-number",String(value)));stats.append(box)});makeList(list,filtered,"No payment records found.",x=>{const p=patients.find(v=>String(v.id)===String(x.patientId))||{};return cardRow((p.name||x.patientName||"Patient")+" · ৳"+Number(x.amount||0).toLocaleString("en-BD"),x.date+" · "+x.method+" · "+x.status+(x.note?" · "+x.note:""),[btn("Delete","small-btn danger-btn",async()=>{if(confirm("Delete this payment record?")){await remove("payments",x.id);await draw()}})])})};
 search.addEventListener("input",()=>draw().catch(e=>msg(history,e.message)));await draw();
}
async function renderInvestigations(){
 const s=setupSection("investigations","Investigations","Record investigation orders and results against a patient");
 const wrap=node("div");s.append(wrap);
 formBox(wrap,"Add investigation","Store test name, date, status and result summary",[selectField("Patient *","iPatient",[]),field("Test / investigation *","iTest"),field("Date","iDate","date"),selectField("Status","iStatus",[["ordered","Ordered"],["sample-collected","Sample collected"],["resulted","Result available"]]),field("Result / interpretation notes","iResult","textarea")],async()=>{if(!$("iPatient").value||!$("iTest").value.trim())throw Error("Patient and investigation name are required");await save("investigations",{patientId:Number($("iPatient").value),test:$("iTest").value.trim(),date:$("iDate").value||today(),status:$("iStatus").value,result:$("iResult").value,createdAt:new Date().toISOString()})});
 await patientsOptions("iPatient");$("iDate").value=today();
 const list=panel("Investigation records","Patient-linked");const items=(await getAll("investigations")).sort((a,b)=>String(b.date).localeCompare(String(a.date)));const ps=await getAll("patients");const names=new Map(ps.map(p=>[String(p.id),p.name]));
 makeList(list,items,"No investigations recorded.",x=>cardRow((names.get(String(x.patientId))||"Unknown patient")+" · "+x.test,x.date+" · "+x.status+" · "+(x.result||"No result entered"),[btn("Delete","small-btn danger-btn",async()=>{if(confirm("Delete this investigation record?")){await remove("investigations",x.id);await renderAll()}})]));s.append(list)
}
async function renderReports(){
 const s=setupSection("reports","Reports","Attach report files locally to a patient record. Files remain on this device.");
 const c=panel("Attach report","PDF or image file");const f=node("form");const g=node("div","clinical-grid");g.append(selectField("Patient *","rPatient",[]),field("Report title *","rTitle"),field("Report date","rDate","date"));const fileWrap=node("div","field full");fileWrap.append(node("label","","Select file"));const file=node("input");file.type="file";file.accept=".pdf,image/*";file.id="rFile";fileWrap.append(file);g.append(fileWrap,field("Notes","rNotes","textarea"));f.append(g);const actions=node("div","form-actions");const b=node("button","primary","Save report");b.type="submit";actions.append(b);f.append(actions);f.addEventListener("submit",async e=>{e.preventDefault();const blob=file.files[0];if(!$("rPatient").value||!$("rTitle").value.trim()||!blob){msg(c,"Select patient, title and a file.");return}if(blob.size>15*1024*1024){msg(c,"Maximum file size is 15 MB.");return}try{await save("reports",{patientId:Number($("rPatient").value),title:$("rTitle").value.trim(),date:$("rDate").value||today(),notes:$("rNotes").value,fileName:blob.name,mimeType:blob.type,blob,createdAt:new Date().toISOString()});await renderAll()}catch(err){msg(c,"Could not save file: "+err.message)}});c.append(f);s.append(c);await patientsOptions("rPatient");$("rDate").value=today();
 const list=panel("Stored reports","Local attachments");const items=(await getAll("reports")).sort((a,b)=>String(b.date).localeCompare(String(a.date)));const ps=await getAll("patients");const names=new Map(ps.map(p=>[String(p.id),p.name]));
 makeList(list,items,"No reports attached.",x=>cardRow((names.get(String(x.patientId))||"Unknown patient")+" · "+x.title,x.date+" · "+x.fileName+" · "+Math.round((x.blob?.size||0)/1024)+" KB · "+(x.notes||""),[btn("Open","small-btn",()=>{const url=URL.createObjectURL(x.blob);const w=window.open(url,"_blank");if(!w)alert("Allow pop-ups to open the report.");setTimeout(()=>URL.revokeObjectURL(url),60000)}),btn("Delete","small-btn danger-btn",async()=>{if(confirm("Delete this attached report?")){await remove("reports",x.id);await renderAll()}})]));s.append(list)
}
async function updateDashboard(){
 const counts=await Promise.all(["patients","visits","followups","appointments","prescriptions"].map(getAll));
 const statNumbers=document.querySelectorAll("#dashboard .stat-number");
 if(statNumbers[1])statNumbers[1].textContent=counts[1].filter(v=>v.date===today()).length;
 if(statNumbers[2])statNumbers[2].textContent=counts[2].filter(v=>v.status!=="completed").length;
 const stats=document.querySelectorAll("#dashboard .stat-foot");if(stats[1])stats[1].textContent="Visits recorded today";if(stats[2])stats[2].textContent="Pending review";
 const grid=$("dashboard");const recentCards=grid.querySelectorAll(".grid-two .card");if(recentCards[0]){const latest=counts[0].slice().sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt))).slice(0,5);const target=recentCards[0].querySelector("#recent");if(target){target.replaceChildren();if(!latest.length)target.append(node("div","empty","No patients registered yet."));latest.forEach(p=>target.append(cardRow(p.name||"Patient",["#"+p.id,p.age? p.age+" years":"",p.phone].filter(Boolean).join(" · "),[btn("Open","small-btn",()=>openProfile(p.id))])))}} 
}
async function renderAll(){if(!ready)return;await Promise.all([renderAppointments(),renderPayments(),renderPrescriptions(),renderInvestigations(),renderReports(),renderFollowups(),updateDashboard()])}
function openProfile(id){if(typeof window.openProfile==="function")window.openProfile(id)}

async function bytesToB64(buffer){const bytes=new Uint8Array(buffer);let out="";for(let i=0;i<bytes.length;i+=0x8000)out+=String.fromCharCode(...bytes.subarray(i,i+0x8000));return btoa(out)}
function b64ToBytes(value){return Uint8Array.from(atob(value),c=>c.charCodeAt(0))}
async function blobToRecord(value){if(value instanceof Blob)return {__blob:true,type:value.type,data:await bytesToB64(await value.arrayBuffer())};return value}
async function recordFromBackup(value){if(value&&value.__blob)return new Blob([b64ToBytes(value.data)],{type:value.type||"application/octet-stream"});return value}
async function deriveBackupKey(pass,salt){const material=await crypto.subtle.importKey("raw",new TextEncoder().encode(pass),"PBKDF2",false,["deriveKey"]);return crypto.subtle.deriveKey({name:"PBKDF2",salt,iterations:310000,hash:"SHA-256"},material,{name:"AES-GCM",length:256},false,["encrypt","decrypt"])}
function downloadFile(name,content){const url=URL.createObjectURL(new Blob([content],{type:"application/json"}));const a=node("a");a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000)}
function isPrescriptionDesignKey(key){return key==="rx-head"||key==="rx-layout"||key==="rx-patient-layout"||key==="rx-pads"||key.startsWith("rx-t-")||/logo|header|footer|layout|position/i.test(key)}
function readPrescriptionDeskStorage(){
 const snapshot={};
 try{for(let i=0;i<localStorage.length;i++){const key=localStorage.key(i);if(key&&isPrescriptionDesignKey(key))snapshot[key]=localStorage.getItem(key)}}
 catch(error){throw Error("Could not read Prescription Desk settings for backup: "+error.message)}
 return snapshot;
}
function restorePrescriptionDeskStorage(snapshot){
 if(!snapshot||typeof snapshot!=="object"||Array.isArray(snapshot))throw Error("Prescription Desk backup data is invalid");
 const previous=readPrescriptionDeskStorage();
 const apply=values=>{
  for(const key of Object.keys(readPrescriptionDeskStorage()))localStorage.removeItem(key);
  Object.entries(values).forEach(([key,value])=>{if(!isPrescriptionDesignKey(key)||typeof value!=="string")throw Error("Invalid Prescription Desk setting: "+key);localStorage.setItem(key,value)});
 };
 try{apply(snapshot)}
 catch(error){try{apply(previous)}catch(rollbackError){console.error("Prescription Desk storage rollback failed",rollbackError)}throw Error("Could not restore Prescription Desk settings: "+error.message)}
}
async function exportPrescriptionSettings(){
 const allowedMetaKeys=["practiceProfile","chamberProfiles"];
 const appMeta=[];
 for(const key of allowedMetaKeys){const value=await getMeta(key);if(value)appMeta.push(value)}
 const payload={format:"ShifaPrescriptionSettings",version:1,createdAt:new Date().toISOString(),prescriptionDeskStorage:readPrescriptionDeskStorage(),appMeta};
 downloadFile("shifa-prescription-settings-"+today()+".shifasettings.json",JSON.stringify(payload,null,2));
}
async function importPrescriptionSettings(file){
 const payload=JSON.parse(await file.text());
 if(!payload||payload.format!=="ShifaPrescriptionSettings"||payload.version!==1)throw Error("এটি Shifa Prescription Settings ফাইল নয় বা ফাইলের version সমর্থিত নয়।");
 const values=payload.prescriptionDeskStorage;
 if(!values||typeof values!=="object"||Array.isArray(values))throw Error("Settings file is incomplete.");
 const entries=Object.entries(values);
 if(entries.length>500)throw Error("Settings file contains too many entries.");
 for(const [key,value] of entries){if(!isPrescriptionDesignKey(key)||typeof value!=="string")throw Error("Invalid Prescription Desk setting: "+key)}
 const allowedMetaKeys=["practiceProfile","chamberProfiles"],metaRows=payload.appMeta;
 if(!Array.isArray(metaRows)||metaRows.some(row=>!row||!allowedMetaKeys.includes(row.key))||new Set(metaRows.map(row=>row.key)).size!==metaRows.length)throw Error("Invalid chamber/profile settings in this file.");
 const previousDesk=readPrescriptionDeskStorage(),previousMeta={};
 for(const key of allowedMetaKeys)previousMeta[key]=await getMeta(key);
 if(!confirm("শুধু Prescription Desk-এর নাম, Chamber, Header/Footer, Logo, Layout, Templates এবং Practice/Chamber Profile settings Import হবে। Patient বা prescription records পরিবর্তন হবে না। এই ডিভাইসের বর্তমান settings প্রতিস্থাপিত হবে। Continue?"))return false;
 restorePrescriptionDeskStorage(values);
 try{
  await new Promise((resolve,reject)=>{
   const tx=db.transaction("appMeta","readwrite"),store=tx.objectStore("appMeta"),incoming=new Map(metaRows.map(row=>[row.key,row]));
   allowedMetaKeys.forEach(key=>incoming.has(key)?store.put(incoming.get(key)):store.delete(key));
   tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||new Error("Settings import aborted"));
  });
 }catch(error){
  try{restorePrescriptionDeskStorage(previousDesk)}catch(rollbackError){console.error("Settings import rollback failed",rollbackError)}
  try{await new Promise((resolve,reject)=>{const tx=db.transaction("appMeta","readwrite"),store=tx.objectStore("appMeta");allowedMetaKeys.forEach(key=>previousMeta[key]?store.put(previousMeta[key]):store.delete(key));tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||new Error("Settings rollback aborted"))})}catch(rollbackError){console.error("Practice profile rollback failed",rollbackError)}
  throw error;
 }
 return entries.length;
}
async function exportEncryptedBackup(pass){
 const names=["patients","visits","clinicalRecords","appointments","prescriptions","medicines","investigations","reports","followups","payments","appMeta"];
 const data={};for(const name of names){data[name]=(await getAll(name)).map(async x=>{const y={...x};if(y.blob)y.blob=await blobToRecord(y.blob);return y});data[name]=await Promise.all(data[name])}
 const payload={format:"PersonalMedicalSuiteEncryptedBackup",version:2,createdAt:new Date().toISOString(),stores:data,prescriptionDeskStorage:readPrescriptionDeskStorage()};
 const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12)),key=await deriveBackupKey(pass,salt);
 const cipher=await crypto.subtle.encrypt({name:"AES-GCM",iv},key,new TextEncoder().encode(JSON.stringify(payload)));
 const envelope={format:"PMS-ENCRYPTED-BACKUP",version:2,iterations:310000,salt:await bytesToB64(salt),iv:await bytesToB64(iv),ciphertext:await bytesToB64(cipher)};
 downloadFile("personal-medical-suite-backup-"+today()+".pmsbackup",JSON.stringify(envelope));
}
async function restoreEncryptedBackup(file,pass){
 const envelope=JSON.parse(await file.text());if(envelope.format!=="PMS-ENCRYPTED-BACKUP"||![1,2].includes(envelope.version))throw Error("Unsupported backup format");
 const key=await deriveBackupKey(pass,b64ToBytes(envelope.salt));let plain;
 try{plain=await crypto.subtle.decrypt({name:"AES-GCM",iv:b64ToBytes(envelope.iv)},key,b64ToBytes(envelope.ciphertext))}catch(e){throw Error("Incorrect passphrase or damaged backup")}
 const payload=JSON.parse(new TextDecoder().decode(plain));if(payload.format!=="PersonalMedicalSuiteEncryptedBackup"||![1,2].includes(payload.version)||!payload.stores)throw Error("Backup contents are invalid");
 const names=["patients","visits","clinicalRecords","appointments","prescriptions","medicines","investigations","reports","followups","payments","appMeta"];
 for(const name of names){if(!Array.isArray(payload.stores[name])){if(name==="payments"||name==="appMeta")payload.stores[name]=[];else throw Error("Backup is missing "+name)}}
 const restored={};for(const name of names)restored[name]=await Promise.all(payload.stores[name].map(async x=>{const y={...x};if(y.blob)y.blob=await recordFromBackup(y.blob);return y}));
 if(!confirm("Restore this encrypted backup? Existing patient, visit, clinical, module records and Prescription Desk settings on this device will be replaced. This cannot be undone."))return false;
 const previousDesk=readPrescriptionDeskStorage(),hasDeskSnapshot=payload.version>=2&&payload.prescriptionDeskStorage&&typeof payload.prescriptionDeskStorage==="object";
 if(hasDeskSnapshot)restorePrescriptionDeskStorage(payload.prescriptionDeskStorage);
 try{
  await new Promise((resolve,reject)=>{const tx=db.transaction(names,"readwrite");names.forEach(name=>{const store=tx.objectStore(name);store.clear();restored[name].forEach(record=>store.put(record))});tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||new Error("Restore aborted"))});
 }catch(error){if(hasDeskSnapshot)try{restorePrescriptionDeskStorage(previousDesk)}catch(rollbackError){console.error("Backup rollback failed",rollbackError)}throw error}
 await renderAll();if(typeof refresh==="function")refresh();return true;
}

async function renderChamberProfiles(){
 const section=$("settings");if(!section||section.querySelector("#chamberProfilesPanel"))return;
 const c=panel("Chambers & prescription pads","Create multiple chamber profiles. Choose the appropriate chamber while booking a serial or preparing a prescription.");c.id="chamberProfilesPanel";
 const form=node("form");const grid=node("div","clinical-grid");
 const defs=[["Chamber / clinic name *","cpName"],["Address","cpAddress"],["Contact number","cpPhone"],["Prescription pad header","cpHeader"],["Prescription footer / note","cpFooter"]];
 defs.forEach(([label,id])=>grid.append(field(label,id,id==="cpFooter"?"textarea":"text")));
 const defaultWrap=node("div","field");const defaultLabel=node("label","","Make this the default chamber");const defaultCheck=node("input");defaultCheck.type="checkbox";defaultCheck.id="cpDefault";defaultWrap.append(defaultLabel,defaultCheck);grid.append(defaultWrap);
 form.append(grid);const actions=node("div","form-actions");const saveBtn=node("button","primary","Save chamber profile");saveBtn.type="submit";actions.append(saveBtn);const clearBtn=btn("Clear form","secondary",()=>{form.reset();form.dataset.editId=""});actions.append(clearBtn);form.append(actions);
 const status=node("div","notice","Chamber profiles are saved locally and included in encrypted backups.");form.append(status);c.append(form);
 const list=node("div","");c.append(list);section.append(c);
 let profiles=[];
 const load=async()=>{const data=await getMeta("chamberProfiles");profiles=Array.isArray(data?.profiles)?data.profiles:[];list.replaceChildren();if(!profiles.length){list.append(node("div","empty","No additional chamber profiles yet. Your primary chamber profile remains available."));return}
 profiles.forEach(p=>{const actions=[btn("Edit","small-btn",()=>{form.dataset.editId=p.id;$("cpName").value=p.name||"";$("cpAddress").value=p.address||"";$("cpPhone").value=p.phone||"";$("cpHeader").value=p.padHeader||"";$("cpFooter").value=p.footer||"";$("cpDefault").checked=!!p.isDefault;saveBtn.textContent="Update chamber profile"})];
 if(profiles.length>1)actions.push(btn("Delete","small-btn danger-btn",async()=>{if(!confirm("Delete this chamber profile? Existing appointments and saved prescriptions will remain unchanged."))return;profiles=profiles.filter(x=>x.id!==p.id);if(!profiles.some(x=>x.isDefault)&&profiles.length)profiles[0].isDefault=true;await setMeta({key:"chamberProfiles",profiles,updatedAt:new Date().toISOString()});await load();await renderAll()}));
 list.append(cardRow((p.name||"Unnamed chamber")+(p.isDefault?" · Default":""),[p.address,p.phone,p.padHeader].filter(Boolean).join(" · "),actions));
 });
 };
 form.addEventListener("submit",async e=>{e.preventDefault();const name=$("cpName").value.trim();if(!name){status.textContent="Enter a chamber name.";return}const editId=form.dataset.editId||"";const id=editId||("ch-"+Date.now().toString(36));const item={id,name,address:$("cpAddress").value.trim(),phone:$("cpPhone").value.trim(),padHeader:$("cpHeader").value.trim(),footer:$("cpFooter").value.trim(),isDefault:$("cpDefault").checked||profiles.length===0};profiles=profiles.filter(x=>x.id!==id).map(x=>item.isDefault?{...x,isDefault:false}:x);profiles.push(item);if(!profiles.some(x=>x.isDefault))profiles[0].isDefault=true;try{await setMeta({key:"chamberProfiles",profiles,updatedAt:new Date().toISOString()});form.reset();form.dataset.editId="";saveBtn.textContent="Save chamber profile";status.textContent="Chamber profile saved.";await load();await renderAll()}catch(error){status.textContent="Could not save chamber: "+error.message}});
 await load();
}

function renderPracticeSettings(){
 const section=$("settings");if(!section||section.querySelector("#practiceProfilePanel"))return;
 const c=panel("Doctor & chamber profile","Your details are reused automatically on new prescription pads and appointment serials");c.id="practiceProfilePanel";
 const form=node("form");const grid=node("div","clinical-grid");
 const defs=[["Doctor's name","spDoctor"],["Qualification","spQualification"],["BMDC registration","spBmdc"],["Primary chamber name","spChamber"],["Chamber address","spAddress"],["Contact number","spPhone"],["Prescription pad header","spPadHeader"],["Prescription footer / note","spFooter"]];
 defs.forEach(([label,id])=>grid.append(field(label,id,id==="spFooter"?"textarea":"text")));
 form.append(grid);const actions=node("div","form-actions");const saveBtn=node("button","primary","Save practice profile");saveBtn.type="submit";actions.append(saveBtn);form.append(actions);const status=node("div","notice","Saved only on this device.");form.append(status);c.append(form);section.append(c);
 getMeta("practiceProfile").then(data=>{if(!data)return;const map={spDoctor:"doctor",spQualification:"qualification",spBmdc:"bmdc",spChamber:"chamber",spAddress:"address",spPhone:"phone",spPadHeader:"padHeader",spFooter:"footer"};Object.entries(map).forEach(([id,key])=>{if($(id))$(id).value=data[key]||""})}).catch(e=>status.textContent="Could not load profile: "+e.message);
 form.addEventListener("submit",async e=>{e.preventDefault();const value={key:"practiceProfile",doctor:$("spDoctor").value.trim(),qualification:$("spQualification").value.trim(),bmdc:$("spBmdc").value.trim(),chamber:$("spChamber").value.trim(),address:$("spAddress").value.trim(),phone:$("spPhone").value.trim(),padHeader:$("spPadHeader").value.trim(),footer:$("spFooter").value.trim(),updatedAt:new Date().toISOString()};try{await setMeta(value);status.textContent="Practice profile saved. New prescriptions will use these details by default."}catch(error){status.textContent="Could not save profile: "+error.message}});
}
function renderBackupSettings(){
 const section=$("settings");if(!section)return;
 if(!section.querySelector("#settingsTransferPanel")){
  const transfer=panel("Prescription settings transfer","Move Primary, My Prescription, Chamber, Logo, Header/Footer, Templates and Layout settings between Safari and the Home Screen app. This file does not contain patient records.");
  transfer.id="settingsTransferPanel";
  const exportButton=btn("Export prescription settings","primary",async()=>{try{await exportPrescriptionSettings();msg(transfer,"Settings file exported. Import this file in the other Shifa app/browser.")}catch(error){msg(transfer,"Export failed: "+error.message)}});
  const file=node("input");file.type="file";file.accept=".shifasettings.json,.json,application/json";file.style.cssText="display:block;width:100%;margin:12px 0";
  const importButton=btn("Import selected settings","secondary",async()=>{if(!file.files[0]){msg(transfer,"আগে Safari থেকে Export করা settings file নির্বাচন করুন।");return}try{const count=await importPrescriptionSettings(file.files[0]);if(count!==false){alert("Settings Import সফল হয়েছে। Shifa এখন reload হবে।");location.reload()}}catch(error){msg(transfer,"Import failed: "+error.message)}});
  transfer.append(node("p","subtle","প্রথমে Safari-তে Export করুন। এরপর একই ফাইল Home Screen app-এ Import করুন। এটি সম্পূর্ণ offline-এ কাজ করবে।"),exportButton,file,importButton,node("p","notice","Import করলে শুধু Settings প্রতিস্থাপিত হবে; Patient, Prescription ও অন্যান্য records অক্ষত থাকবে।"));
  section.append(transfer);
 }
 if(section.querySelector("#backupPanel"))return;
 const c=panel("Encrypted backup & restore","AES-256-GCM encrypted backup file");
 c.id="backupPanel";
 const p=node("p","subtle","Create a password-encrypted backup of patient, clinical, prescription, appointment, payment, investigation, follow-up and report data. The backup password is not stored. Keep it safe; it cannot be recovered.");
 const pass=node("input");pass.type="password";pass.id="backupPass";pass.placeholder="Backup password (12+ characters)";pass.autocomplete="new-password";pass.style.cssText="width:100%;padding:12px;margin:8px 0;background:var(--panel2);color:var(--text);border:1px solid var(--line);border-radius:9px";
 const exp=btn("Export encrypted backup","primary",async()=>{if(pass.value.length<12){msg(c,"Use a backup password of at least 12 characters.");return}try{await exportEncryptedBackup(pass.value);msg(c,"Encrypted backup file created. Store it somewhere private and safe.")}catch(e){msg(c,"Backup failed: "+e.message)}});
 const file=node("input");file.type="file";file.accept=".pmsbackup,.json,application/json";file.style.cssText="display:block;width:100%;margin:12px 0";
 const imp=btn("Restore selected backup","secondary",async()=>{if(!file.files[0]){msg(c,"Choose a backup file first.");return}if(pass.value.length<12){msg(c,"Enter the backup password.");return}try{const ok=await restoreEncryptedBackup(file.files[0],pass.value);if(ok)msg(c,"Backup restored successfully. Reopen the app if any screen appears stale.")}catch(e){msg(c,"Restore failed: "+e.message)}});
 c.append(p,pass,exp,file,imp,node("p","notice","Important: this encrypts the backup file only. The live IndexedDB database is still not encrypted at rest. Keep using dummy data until full at-rest encryption and recovery testing are completed."));
 section.append(c);
}


 // Same-origin bridge: prescription desk uses the existing local IndexedDB catalogue.
 window.addEventListener("message",async event=>{
  const frame=$("prescriptionDeskFrame");
  if(event.origin!==location.origin||!frame||event.source!==frame.contentWindow)return;
  const message=event.data||{},id=message.id,action=message.action,payload=message.payload||{};
  if(!id||typeof action!=="string"||(!action.startsWith("drugdb:")&&!action.startsWith("rx:")))return;
  try{
   if(!ready){const opened=await dbReady;if(!opened||!db)throw Error("The local medicine database is not ready yet. Please retry.");}
   let result;
   if(action==="drugdb:init")result={count:await countStore("medicineCatalogue"),meta:await getMeta("medicineCatalogueImport"),personal:await getAll("medicines")};
   else if(action==="drugdb:search")result=await findCatalogue(payload.query,payload.system||"all",50);
   else if(action==="drugdb:import"){
    const status={textContent:"",setAttribute(){}},button={disabled:false,textContent:""};
    await importMedicineCatalogue(status,button);
    result={status:status.textContent,count:await countStore("medicineCatalogue"),meta:await getMeta("medicineCatalogueImport")};
   }else if(action==="drugdb:legacy"){
    const marker=await getMeta("legacyRxDrugsImported");
    if(!marker){
     const existing=await getAll("medicines"),items=Array.isArray(payload.items)?payload.items:[];
     for(const row of items){
      if(!Array.isArray(row))continue;
      const item={manufacturer:String(row[0]||"").trim(),generic:String(row[1]||"").trim(),brand:String(row[2]||"").trim()};
      if(!item.generic&&!item.brand)continue;
      if(existing.some(x=>String(x.generic||"").toLowerCase()===item.generic.toLowerCase()&&String(x.brand||"").toLowerCase()===item.brand.toLowerCase()&&String(x.manufacturer||"").toLowerCase()===item.manufacturer.toLowerCase()))continue;
      await save("medicines",{...item,strength:"",form:"",price:"",source:"Migrated from previous Drug Database",createdAt:new Date().toISOString()});
      existing.push(item);
     }
     await setMeta({key:"legacyRxDrugsImported",importedAt:new Date().toISOString(),count:items.length});
    }
    result=true;
   }else if(action==="drugdb:save"){
    if(!String(payload.generic||"").trim())throw Error("Generic name is required.");
    result=await save("medicines",{...(payload.id!=null&&payload.id!==""?{id:payload.id}:{}),generic:String(payload.generic).trim(),brand:String(payload.brand||"").trim(),strength:String(payload.strength||"").trim(),form:String(payload.form||"").trim(),manufacturer:String(payload.manufacturer||"").trim(),price:String(payload.price||"").trim(),defaultDose:String(payload.defaultDose||"").trim(),defaultMeal:String(payload.defaultMeal||"").trim(),source:String(payload.source||"").trim(),createdAt:new Date().toISOString()});
   }else if(action==="drugdb:delete"){await remove("medicines",payload.id);result=true}
   else if(action==="drugdb:personal")result=await getAll("medicines");
   else if(action==="rx:save"||action==="rx:sync"){
    const records=action==="rx:save"?[payload.record]:Array.isArray(payload.records)?payload.records:[];
    const patients=await getAll("patients");
    const normal=value=>String(value||"").trim().toLowerCase();
    const phone=value=>String(value||"").replace(/\D/g,"");
    let saved=0;
    for(const raw of records){
     if(!raw||typeof raw!=="object"||!raw.id)continue;
     const mobile=phone(raw.mobile),name=normal(raw.name);
     const byPhone=mobile?patients.filter(p=>phone(p.phone)===mobile):[];
     const byName=name?patients.filter(p=>normal(p.name)===name):[];
     const matched=byPhone.length===1?byPhone[0]:(!mobile&&byName.length===1?byName[0]:null);
     const record={...raw,source:"Prescription Desk",patientId:matched?matched.id:null,patientName:matched?.name||String(raw.name||""),updatedAt:new Date().toISOString()};
     await save("prescriptions",record);saved++;
    }
    result={saved};await updateDashboard();
   }else if(action==="rx:delete"){
    await remove("prescriptions",payload.id);result=true;await updateDashboard();
   }else throw Error("Unsupported database action.");
   event.source.postMessage({id,ok:true,result},location.origin);
  }catch(error){event.source.postMessage({id,ok:false,error:error.message||String(error)},location.origin)}
 });

 window.refreshMedicalModules=renderAll;window.refreshDashboard=updateDashboard;

function boot(){
 // Keep the main application database connection alive: index.html uses the shared global db.
 // Opening a second connection is safe; closing the shared one breaks patient and clinical workflows.
 const req=indexedDB.open(DB_NAME,DB_VERSION);
 req.onupgradeneeded=e=>{
  const d=e.target.result;
  const defs={appointments:[["patientId","patientId"],["date","date"]],payments:[["patientId","patientId"],["date","date"],["appointmentId","appointmentId"]],prescriptions:[["patientId","patientId"],["date","date"]],medicines:[["generic","generic"],["brand","brand"]],investigations:[["patientId","patientId"],["date","date"]],reports:[["patientId","patientId"],["date","date"]],followups:[["patientId","patientId"],["dueDate","dueDate"]]};
  Object.entries(defs).forEach(([name,indexes])=>{let st;if(!d.objectStoreNames.contains(name))st=d.createObjectStore(name,{keyPath:"id",autoIncrement:true});else st=e.target.transaction.objectStore(name);indexes.forEach(([idx,path])=>{if(!st.indexNames.contains(idx))st.createIndex(idx,path,{unique:false})})});
  let cat;if(!d.objectStoreNames.contains("medicineCatalogue"))cat=d.createObjectStore("medicineCatalogue",{keyPath:"recordKey"});else cat=e.target.transaction.objectStore("medicineCatalogue");
  if(!cat.indexNames.contains("system"))cat.createIndex("system","system",{unique:false});
  if(!cat.indexNames.contains("searchTerms"))cat.createIndex("searchTerms","searchTerms",{unique:false,multiEntry:true});
  if(!d.objectStoreNames.contains("appMeta"))d.createObjectStore("appMeta",{keyPath:"key"});
 };
 req.onsuccess=async()=>{
  window.db=req.result;db=window.db;db.onversionchange=()=>db.close();ready=true;signalDbReady(true);
  try{renderPracticeSettings();renderChamberProfiles();renderBackupSettings();await renderAll();if(typeof refresh==="function")refresh()}
  catch(e){console.error("Module initialization error",e);const status=$("status");if(status)status.textContent="Module error"}
 };
 req.onerror=()=>{signalDbReady(false);const status=$("status");if(status)status.textContent="Database error"};
}
window.addEventListener("load",boot);
})();
