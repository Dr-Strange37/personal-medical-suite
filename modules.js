(()=>{
"use strict";
const DB_NAME="PersonalMedicalSuite", DB_VERSION=8;
let ready=false, activePatient=null;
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
  let cache=null;try{if(window.caches)cache=await caches.open("medical-suite-v49")}catch(cacheError){console.warn("Offline dataset cache unavailable",cacheError)}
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
 const formNotice=node("div","notice","Serial number will be generated automatically.");form.append(formNotice);formCard.append(form);s.append(formCard);
 const fillPatients=(q="")=>{const current=patientSelect.value;patientSelect.replaceChildren();const first=node("option","","Select patient");first.value="";patientSelect.append(first);patients.filter(p=>[p.name,p.phone,p.address,p.regNo,p.id].join(" ").toLowerCase().includes(q.toLowerCase())).sort((a,b)=>String(a.name||"").localeCompare(String(b.name||""))).forEach(p=>{const o=node("option","",(p.name||"Unnamed")+" · "+(p.regNo||"SHF-"+new Date(p.createdAt||Date.now()).getFullYear()+"-"+String(p.id).padStart(6,"0"))+(p.phone?" · "+p.phone:""));o.value=p.id;patientSelect.append(o)});if([...patientSelect.options].some(o=>o.value===current))patientSelect.value=current};
 fillPatients();patientSearch.addEventListener("input",()=>fillPatients(patientSearch.value));
 $("aDate").value=today();$("aChamber").value=chamberDefault;
 form.addEventListener("submit",async e=>{e.preventDefault();const patientId=Number(patientSelect.value),date=$("aDate").value,chamber=$("aChamber").value.trim()||"Main Chamber";if(!patientId||!date){formNotice.textContent="Select a patient and appointment date.";return}
 try{const current=await getAll("appointments");const same=current.filter(x=>x.date===date&&(x.chamber||"Main Chamber")===chamber);const serial=same.reduce((max,x)=>Math.max(max,Number(x.serialNo)||0),0)+1;const patient=patients.find(p=>Number(p.id)===patientId);const item={patientId,date,time:$("aTime").value,chamber,visitType:$("aVisitType").value,status:$("aStatus").value,reason:$("aReason").value.trim(),serialNo:serial,serialLabel:String(serial).padStart(2,"0"),patientName:patient?.name||"",patientRegNo:patient?.regNo||"",createdAt:new Date().toISOString()};await save("appointments",item);form.reset();$("aDate").value=today();$("aChamber").value=chamberDefault;fillPatients();formNotice.textContent="Serial "+item.serialLabel+" assigned successfully.";await renderAll()}catch(error){formNotice.textContent="Could not save appointment: "+error.message}
 });
 const queue=panel("Today's chamber queue","Live status board · mark arrival, complete or cancel");const queueTools=node("div","toolbar");const dateFilter=node("input");dateFilter.type="date";dateFilter.value=today();dateFilter.className="search";dateFilter.style.width="auto";const chamberFilter=node("input");chamberFilter.className="search";chamberFilter.placeholder="Filter chamber";chamberFilter.value=chamberDefault;chamberFilter.style.width="min(100%,220px)";queueTools.append(dateFilter,chamberFilter);queue.append(queueTools);const queueStats=node("div","stats");const queueList=node("div","");queue.append(queueStats,queueList);s.append(queue);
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
 const section=setupSection("prescriptions","Prescription Writing & Editing","Complete prescription editor · patient history · medicine catalogue · editable saved prescriptions");
 const practice=await getMeta("practiceProfile");
 const chamberData=await getMeta("chamberProfiles");
 const chamberProfiles=Array.isArray(chamberData?.profiles)?chamberData.profiles:[];
 const defaultChamber=chamberProfiles.find(x=>x.isDefault)||null;
 const padProfiles=chamberProfiles.length?chamberProfiles:[{id:"primary",name:practice?.chamber||"Primary chamber",address:practice?.address||"",phone:practice?.phone||"",padHeader:practice?.padHeader||"",footer:practice?.footer||""}];
 const patients=await getAll("patients");
 patients.sort((a,b)=>String(a.name||"").localeCompare(String(b.name||"")));
 const prescriptions=(await getAll("prescriptions")).sort((a,b)=>String(b.date||"").localeCompare(String(a.date||"")));
 const names=new Map(patients.map(p=>[String(p.id),p.name||"Unknown patient"]));
 let editingId=null,currentVisitNo=null;
 const editor=panel("Prescription editor","Select a patient, write clinical notes and medicine orders, then save, edit or print.");
 editor.classList.add("rx-prescription-editor");
 const editorTop=node("div","rx-editor-toolbar");
 const modeLabel=node("span","badge","NEW PRESCRIPTION");modeLabel.id="rxEditorMode";
 const saveStatus=node("span","subtle","Unsaved changes");saveStatus.id="rxSaveStatus";
 editorTop.append(modeLabel,saveStatus);editor.append(editorTop);
 const lookup=node("div","field rx-patient-lookup");
 lookup.append(node("label","","Patient search · name, mobile, address, registration no. or patient ID"));
 const search=node("input","search");search.placeholder="Search patient…";lookup.append(search);
 const patientSelect=node("select");patientSelect.id="rxPatient";
 lookup.append(patientSelect);editor.append(lookup);
 const fillPatients=(q="",selected="")=>{
  patientSelect.replaceChildren();const first=node("option","","Select patient");first.value="";patientSelect.append(first);
  patients.filter(p=>[p.name,p.phone,p.address,p.regNo,p.id].join(" ").toLowerCase().includes(q.toLowerCase())).forEach(p=>{
   const o=node("option","",(p.name||"Unnamed")+" · #"+p.id+(p.phone?" · "+p.phone:""));o.value=String(p.id);patientSelect.append(o);
  });
  if(selected&&[...patientSelect.options].some(o=>o.value===String(selected)))patientSelect.value=String(selected);
 };
 fillPatients();search.addEventListener("input",()=>fillPatients(search.value,patientSelect.value));
 const patientSummary=node("div","notice rx-patient-summary","Choose a patient to see demographics, allergies and visit history.");editor.append(patientSummary);
 const history=node("div","rx-patient-history");editor.append(history);
 const fieldsCard=panel("Clinical notes","Write the clinical assessment and plan. All fields remain editable before and after saving.");
 const g=node("div","clinical-grid rx-clinical-fields");
 const addField=(label,id,type="text",placeholder="")=>{const w=field(label,id,type,placeholder);g.append(w);return w.querySelector("input,textarea")};
 const date=addField("Prescription date","rxDate","date");date.value=today();
 const appointmentDate=addField("Appointment date","rxAppointmentDate","date");
 const templateWrap=selectField("Clinical template","rxTemplate",[["general","General practice"],["paediatric","Paediatrics"],["medicine","Adult medicine"],["followup","Follow-up / review"],["emergency","Emergency assessment"]]);g.append(templateWrap);
 const doctor=addField("Doctor / qualification / BMDC","rxDoctor","text","Doctor name · MBBS · BMDC registration");doctor.value=[practice?.doctor,practice?.qualification,practice?.bmdc?"BMDC Reg. "+practice.bmdc:""].filter(Boolean).join(" · ");
 const languageWrap=selectField("Prescription language","rxLanguage",[["en","English"],["bn","বাংলা"]]);g.append(languageWrap);
 const complaint=addField("Chief complaints (C/C)","rxComplaint","textarea","Symptoms, duration, relevant positives and negatives");
 const examination=addField("O/E (Box)","rxExamination","textarea","Examination findings and clinical notes");
 const diagnosis=addField("Disease / Condition / Dx","rxDiagnosis","textarea","Disease, condition or diagnosis");
 const investigations=addField("I/X","rxInvestigations","textarea","Investigations advised, reports reviewed and key results");
 const advice=addField("Advice & non-drug management","rxAdvice","textarea","Diet, fluids, activity, counselling and precautions");
 const followup=addField("Follow-up & safety-net advice","rxFollowup","textarea","Review date, danger signs and when to seek urgent care");
 fieldsCard.classList.add("rx-fields-card");fieldsCard.append(g);editor.append(fieldsCard);
 const contextCard=panel("Patient history, vitals & examination","Structured clinical details inspired by the practical ZilSoft workflow.");
 const contextGrid=node("div","clinical-grid rx-context-grid");
 const contextFields={};
 const addContext=(label,key,placeholder="",type="text")=>{const w=field(label,"rxCtx_"+key,type,placeholder);contextGrid.append(w);const el=w.querySelector("input,textarea");contextFields[key]=el;el.addEventListener("input",markDirty);return el};
 addContext("Past medical history","pastHistory","Diabetes, hypertension, asthma, etc.","textarea");
 const historyChecklist=node("div","rx-history-checklist");historyChecklist.style.gridColumn="1 / -1";historyChecklist.append(node("strong","","Relevant past history"));
 const historyOptions=["HTN","DM","Asthma","COPD","IHD","CKD","CLD","CVD / Stroke","Smoking","Tobacco chewing","Malignancy","Psychiatric disorder","Allergy","Drug abuse","Depression"];
 historyOptions.forEach(term=>{const lab=node("label","rx-history-option");const cb=node("input");cb.type="checkbox";cb.addEventListener("change",()=>{const lines=contextFields.pastHistory.value.split(/[,;\n]+/).map(x=>x.trim()).filter(Boolean);const next=cb.checked?[...lines.filter(x=>x!==term),term]:lines.filter(x=>x!==term);contextFields.pastHistory.value=next.join(", ");contextFields.pastHistory.dispatchEvent(new Event("input",{bubbles:true}))});lab.append(cb,node("span","",term));historyChecklist.append(lab)});contextGrid.append(historyChecklist);
 addContext("Past surgical history","surgicalHistory","Previous operations and dates","textarea");
 addContext("Current / previous drug history","drugHistory","Current medicines and recent medication","textarea");
 const drugHistorySearchWrap=field("Add from local medicine catalogue","rxDrugHistorySearch","text","Search brand or generic name");contextGrid.append(drugHistorySearchWrap);
 const drugHistorySearch=drugHistorySearchWrap.querySelector("input");const drugHistoryMatches=node("div","");drugHistoryMatches.style.gridColumn="1 / -1";contextGrid.append(drugHistoryMatches);let drugHistoryTimer;
 drugHistorySearch.addEventListener("input",()=>{clearTimeout(drugHistoryTimer);const q=drugHistorySearch.value.trim();drugHistoryMatches.replaceChildren();if(q.length<2)return;drugHistoryTimer=setTimeout(async()=>{try{const found=await findCatalogue(q,"all",6);drugHistoryMatches.replaceChildren();if(!found.length){drugHistoryMatches.append(node("span","subtle","No local catalogue match. Import the catalogue or type the history manually."));return}found.forEach(drug=>{const label=[drug.brand||drug.generic,drug.generic,drug.strength,drug.form,drug.manufacturer].filter(Boolean).join(" · ");drugHistoryMatches.append(btn(label,"small-btn",()=>{const line=[drug.brand||drug.generic,drug.generic,drug.strength,drug.form].filter(Boolean).join(" — ");contextFields.drugHistory.value=contextFields.drugHistory.value.trim()?contextFields.drugHistory.value.trim()+"\n"+line:line;contextFields.drugHistory.dispatchEvent(new Event("input",{bubbles:true}));drugHistorySearch.value="";drugHistoryMatches.replaceChildren()}))})}catch(error){drugHistoryMatches.textContent="Catalogue search unavailable: "+error.message}},180)});
 addContext("Allergies & reactions","allergies","Drug / food allergies and reaction","textarea");
 addContext("Blood pressure","bp","e.g. 120/80 mmHg");
 addContext("Pulse","pulse","bpm");
 addContext("Temperature","temperature","°C");
 addContext("Respiratory rate","respiratoryRate","/min");
 addContext("SpO₂","spo2","%");
 const weight=addContext("Weight (kg)","weight","kg","number");
 const height=addContext("Height (cm)","height","cm","number");
 const bmi=addContext("BMI (auto-calculated)","bmi","kg/m²");bmi.readOnly=true;
 const heightParts=()=>{const ft=Number(contextFields.heightFeet.value),inch=Number(contextFields.heightInch.value);if(ft||inch){height.value=((ft*12+inch)*2.54).toFixed(1);updateBmi()}};
 const oeHeading=node("div","rx-subheading","O/E BOX — STRUCTURED EXAMINATION");oeHeading.style.gridColumn="1 / -1";contextGrid.append(oeHeading);
 addContext("General condition","general","General appearance, pallor, jaundice, oedema");
 addContext("Heart / CVS","cvs","Heart sounds, murmurs, perfusion");
 addContext("Heart sounds","heart","S1 + S2 + M0");
 addContext("Lungs","lungs","NAD / air entry / added sounds");
 addContext("Respiratory system","respiratory","Air entry, breath sounds, added sounds");
 addContext("Abdomen","abdomen","Soft, non-tender / organomegaly");
 addContext("CNS / neurological","cns","Consciousness, orientation, focal signs");
 addContext("Anaemia","anaemia","Present / absent");
 addContext("Jaundice","jaundice","Present / absent");
 addContext("Cyanosis","cyanosis","Present / absent");
 addContext("Oedema","oedema","Present / absent");
 addContext("Present history","presentHistory","Relevant present history","textarea");
 addContext("Notes","notes","Additional clinical notes","textarea");
 addContext("Insulin","insulin","Units / regimen");
 addContext("Z-Score","zScore","Z-score");
 addContext("BMR","bmr","kcal/day");
 addContext("EDD","edd","Expected date of delivery");
 addContext("Height (feet)","heightFeet","Feet");
 addContext("Height (inch)","heightInch","Inches");
 contextFields.heightFeet.addEventListener("input",heightParts);contextFields.heightInch.addEventListener("input",heightParts);
 addContext("Ideal weight","idealWeight","kg");
 addContext("Weight class","weightClass","Underweight / ideal / overweight");
 const updateBmi=()=>{const w=Number(weight.value),h=Number(height.value);bmi.value=w>0&&h>0?(w/((h/100)**2)).toFixed(1):""};
 weight.addEventListener("input",updateBmi);height.addEventListener("input",updateBmi);
 contextCard.classList.add("rx-context-card");contextCard.append(contextGrid);editor.append(contextCard);
 const calcCard=panel("Clinical calculators & date tools","Reference calculations only — verify inputs and interpret clinically. No calculator makes a diagnosis or prescribes treatment.");
 const calcGrid=node("div","clinical-grid rx-calculator-grid");
 const calcTabBar=node("div","rx-calc-tabs");const calcGroups={};let calcGroup=null;let activeCalcTab="bmi";
 const startCalcGroup=(key,label)=>{const b=btn(label,key==="bmi"?"small-btn active":"small-btn",()=>{activeCalcTab=key;Object.entries(calcGroups).forEach(([k,p])=>p.hidden=k!==key);Object.entries(calcTabButtons).forEach(([k,x])=>x.classList.toggle("active",k===key))});calcTabButtons[key]=b;calcTabBar.append(b);const p=node("div","clinical-grid rx-calc-panel");p.hidden=key!=="bmi";calcGroups[key]=p;calcGrid.append(p);calcGroup=p};
 const calcTabButtons={};
 const calcField=(label,id,type="number",placeholder="")=>{const w=field(label,id,type,placeholder);calcGroup.append(w);return w.querySelector("input,textarea")};
 startCalcGroup("bmi","BMI");
 const calcAge=calcField("Age (years)","rxCalcAge","number","Adult calculations only");
 const calcWeight=calcField("Weight (kg)","rxCalcWeight","number","kg");
 const calcHeight=calcField("Height (cm)","rxCalcHeight","number","cm");
 const calcBmi=calcField("BMI (adult)","rxCalcBmi","text","kg/m²");calcBmi.readOnly=true;
 const calcBmiClass=calcField("Adult BMI category","rxCalcBmiClass","text","Calculated category");calcBmiClass.readOnly=true;
 calcGroup.append(node("p","notice","Adult BMI categories must not be used for children/adolescents or pregnancy. For children, use age- and sex-specific growth charts."));
 startCalcGroup("bmr","BMR");
 const calcBmrWeight=calcField("BMR weight (kg)","rxCalcBmrWeight","number","kg");
 const calcBmrHeight=calcField("BMR height (cm)","rxCalcBmrHeight","number","cm");
 const calcBmrAge=calcField("BMR age (years)","rxCalcBmrAge","number","Adult age");
 const calcBmrSexWrap=selectField("BMR equation sex parameter","rxCalcBmrSex",[["male","Male"],["female","Female"]]);calcGroup.append(calcBmrSexWrap);
 const calcActivityWrap=selectField("Activity factor","rxCalcActivity",[["1.2","Sedentary"],["1.375","Light"],["1.55","Moderate"],["1.725","Very active"],["1.9","Extra active"]]);calcGrid.append(calcActivityWrap);
 const calcBmr=calcField("Estimated BMR (kcal/day)","rxCalcBmr","text","kcal/day");calcBmr.readOnly=true;
 const calcTdee=calcField("Estimated maintenance energy (kcal/day)","rxCalcTdee","text","kcal/day");calcTdee.readOnly=true;
 calcGroup.append(node("p","notice","Adult Mifflin–St Jeor estimate only. Not validated for children, pregnancy, critical illness or individual nutrition prescription."));
 startCalcGroup("insulin","Insulin");
 const calcInsWeight=calcField("Insulin reference weight (kg)","rxCalcInsWeight","number","kg");
 const calcInsUnits=calcField("Clinician-entered units/kg","rxCalcInsUnits","number","Enter a prescribed value");
 const calcInsTotal=calcField("Arithmetic total (units)","rxCalcInsTotal","text","Calculated only");calcInsTotal.readOnly=true;
 calcGroup.append(node("p","notice","Arithmetic aid only. No default dose or split is suggested. Insulin dose selection and regimen require an independent clinician decision; do not copy this calculation into a prescription without verification."));
 startCalcGroup("edd","EDD");
 const calcLmp=calcField("LMP date","rxCalcLmp","date","");
 const calcGest=calcField("Gestational age today","rxCalcGest","text","weeks + days");calcGest.readOnly=true;
 const calcEdd=calcField("Estimated date of delivery (LMP)","rxCalcEdd","date","");calcEdd.readOnly=true;
 startCalcGroup("zscore","Z-Score");
 const calcZscore=calcField("WHO Z-score (manual entry)","rxCalcZscore","text","Enter only from a validated chart");calcZscore.addEventListener("input",()=>{contextFields.zScore.value=calcZscore.value;markDirty()});
 calcGroup.append(node("p","notice","Automatic Z-score calculation is not enabled. Use a validated WHO growth standard and age/sex-specific chart; do not substitute adult BMI or a rough formula."));
 const calcBmiUpdate=()=>{const w=Number(calcWeight.value),h=Number(calcHeight.value),age=Number(calcAge.value);calcBmi.value=w>0&&h>0?(w/((h/100)**2)).toFixed(1):"";contextFields.bmi.value=calcBmi.value;if(w>0)contextFields.weight.value=String(w);if(h>0)contextFields.height.value=String(h);if(!age){calcBmiClass.value="Enter age first";contextFields.weightClass.value="";contextFields.idealWeight.value="";return}if(age<18){calcBmiClass.value="Use paediatric growth chart";contextFields.weightClass.value="Paediatric — use growth chart";contextFields.idealWeight.value="";return}const v=Number(calcBmi.value);calcBmiClass.value=!v?"":v<18.5?"Underweight":v<25?"Normal":v<30?"Overweight":v<35?"Obesity class I":v<40?"Obesity class II":"Obesity class III";contextFields.weightClass.value=calcBmiClass.value;contextFields.idealWeight.value=h>0?(23*(h/100)**2).toFixed(1):""};
 const calcBmrUpdate=()=>{const w=Number(calcBmrWeight.value),h=Number(calcBmrHeight.value),age=Number(calcBmrAge.value),sex=calcBmrSexWrap.querySelector("select").value,activity=Number(calcActivityWrap.querySelector("select").value);if(w<=0||h<=0||age<18){calcBmr.value="";calcTdee.value="";contextFields.bmr.value="";return}const base=10*w+6.25*h-5*age+(sex==="male"?5:-161);calcBmr.value=Math.round(base).toString();calcTdee.value=Math.round(base*activity).toString();contextFields.bmr.value=calcBmr.value+" kcal/day"};
 const calcEddUpdate=()=>{if(!calcLmp.value){calcGest.value="";calcEdd.value="";contextFields.edd.value="";return}const d=new Date(calcLmp.value+"T12:00:00");if(Number.isNaN(d.getTime()))return;const due=new Date(d);due.setDate(due.getDate()+280);calcEdd.value=due.toISOString().slice(0,10);contextFields.edd.value=calcEdd.value;const days=Math.max(0,Math.floor((new Date(today()+"T12:00:00")-d)/86400000));calcGest.value=Math.floor(days/7)+" weeks + "+(days%7)+" days"};
 const calcCopy=btn("Copy weight / height from examination","small-btn",()=>{calcWeight.value=weight.value||"";calcHeight.value=height.value||"";calcBmrWeight.value=weight.value||"";calcBmrHeight.value=height.value||"";calcBmiUpdate();calcBmrUpdate()});
 const calcActions=node("div","form-actions");calcActions.append(calcCopy);calcCard.append(calcTabBar,calcGrid,calcActions);calcCard.classList.add("rx-calculator-card");editor.append(calcCard);
 [calcWeight,calcHeight,calcAge].forEach(el=>el.addEventListener("input",calcBmiUpdate));
 [calcBmrWeight,calcBmrHeight,calcBmrAge].forEach(el=>el.addEventListener("input",calcBmrUpdate));[calcBmrSexWrap,calcActivityWrap].forEach(w=>w.querySelector("select").addEventListener("change",calcBmrUpdate));
 [calcInsWeight,calcInsUnits].forEach(el=>el.addEventListener("input",()=>{const a=Number(calcInsWeight.value),b=Number(calcInsUnits.value);calcInsTotal.value=a>0&&b>0?(a*b).toFixed(2):""}));
 calcLmp.addEventListener("change",calcEddUpdate);
 const richCard=panel("Prescription text editor","Formatted notes with font size, font family, bold, italic, underline and list tools.");
 const richToolbar=node("div","rx-rich-toolbar");
 const padTabBar=node("div","rx-pad-tabs");
 const padTabDefinitions=[["refer","Refer"],["drug","Drug"],["treatment","Treatment"],["advice","Advice"],["prescription","Prescription"],["otNotes","OT Notes"],["salientFeatures","Salient Features"],["history","History"],["medicalCertificate","Medical Certificate"],["others","Others"]];
 let activePadTab="prescription";let padTexts={};const padTabButtons={};
 const switchPadTab=key=>{if(!padTabDefinitions.some(x=>x[0]===key))return;padTexts[activePadTab]=richEditor.innerHTML;activePadTab=key;richEditor.innerHTML=padTexts[key]||"";Object.entries(padTabButtons).forEach(([k,b])=>b.classList.toggle("active",k===key));saveStatus.textContent="Text Pad: "+(padTabDefinitions.find(x=>x[0]===key)?.[1]||key)};
 padTabDefinitions.forEach(([key,label])=>{const b=btn(label,key==="prescription"?"small-btn active":"small-btn",()=>switchPadTab(key));padTabButtons[key]=b;padTabBar.append(b)});
 const richEditor=node("div","rx-rich-editor");richEditor.contentEditable="true";richEditor.setAttribute("role","textbox");richEditor.setAttribute("aria-label","Formatted prescription text");richEditor.dataset.placeholder="Type additional prescription text, notes or structured instructions here…";
 const richFontSize=node("select","small-btn");["1","2","3","4","5","6","7"].forEach(v=>{const o=node("option","",v);o.value=v;richFontSize.append(o)});richFontSize.value="3";
 const richFontFamily=node("select","small-btn");["Arial","Times New Roman","Georgia","Verdana","Noto Sans Bengali"].forEach(v=>{const o=node("option","",v);o.value=v;richFontFamily.append(o)});
 const richAction=(label,command,value)=>{const b=btn(label,"small-btn",()=>{richEditor.focus();document.execCommand(command,false,value||null);saveStatus.textContent="Unsaved changes"});b.addEventListener("mousedown",e=>e.preventDefault());return b};
 richToolbar.append(node("label","","Font size"),richFontSize,node("label","","Font family"),richFontFamily,richAction("B","bold"),richAction("I","italic"),richAction("U","underline"),richAction("• List","insertUnorderedList"),richAction("1. List","insertOrderedList"),richAction("Clear format","removeFormat"));
 richFontSize.addEventListener("change",()=>{richEditor.focus();document.execCommand("fontSize",false,richFontSize.value);saveStatus.textContent="Unsaved changes"});
 richFontFamily.addEventListener("change",()=>{richEditor.focus();document.execCommand("fontName",false,richFontFamily.value);saveStatus.textContent="Unsaved changes"});
 richEditor.addEventListener("input",()=>{padTexts[activePadTab]=richEditor.innerHTML;markDirty()});
 const sanitizeRichHtml=value=>{const box=document.createElement("div");box.innerHTML=String(value||"");box.querySelectorAll("script,style,iframe,object,svg,math").forEach(el=>el.remove());box.querySelectorAll("*").forEach(el=>{Array.from(el.attributes).forEach(a=>{if(a.name!=="style")el.removeAttribute(a.name)});if(el.getAttribute("style")&&/url|expression|javascript/i.test(el.getAttribute("style")))el.removeAttribute("style")});return box.innerHTML};
 richCard.append(richToolbar,padTabBar,richEditor);richCard.classList.add("rx-rich-card");editor.append(richCard);
 const padCard=panel("Prescription pad & print layout","Choose a chamber pad or print on blank paper.");
 const padGrid=node("div","clinical-grid");
 const padProfileWrap=selectField("Chamber / pad profile","rxPadProfile",padProfiles.map(p=>[p.id,p.name]));padGrid.append(padProfileWrap);
 const padProfileSelect=padProfileWrap.querySelector("select");padProfileSelect.value=String(defaultChamber?.id||padProfiles[0].id);
 const printHeaderWrap=field("Pad header / clinic details","rxHeader","text","Clinic name, address and contact");padGrid.append(printHeaderWrap);const printHeader=printHeaderWrap.querySelector("input");
 const printModeWrap=selectField("Print style","rxPrintMode",[["header","Show chamber header"],["blank","Blank prescription paper"]]);padGrid.append(printModeWrap);
 const paperWrap=selectField("Paper size","rxPaperSize",[["A4","A4"],["A5","A5"],["Letter","Letter"]]);padGrid.append(paperWrap);
 let activePadFooter=defaultChamber?.footer??practice?.footer??"";
 const applyPadProfile=()=>{const p=padProfiles.find(x=>String(x.id)===padProfileSelect.value)||padProfiles[0];printHeader.value=p.padHeader||[p.name,p.address,p.phone].filter(Boolean).join(" · ");activePadFooter=p.footer||practice?.footer||""};
 applyPadProfile();padProfileSelect.addEventListener("change",applyPadProfile);
 const printSelection=node("div","rx-print-selection");printSelection.append(node("strong","","Include in printed prescription:"));
 const printSections={pastHistory:true,presentHistory:true,notes:true,edd:true};const printSectionControls={};
 [["pastHistory","Past H/O"],["presentHistory","Present H/O"],["notes","Notes"],["edd","EDD"]].forEach(([key,label])=>{const l=node("label","rx-print-check");const c=node("input");c.type="checkbox";c.checked=true;printSectionControls[key]=c;c.addEventListener("change",()=>{printSections[key]=c.checked;markDirty()});l.append(c,node("span","",label));printSelection.append(l)});
 const pageLayoutDefaults={headerHeight:5.7,headerWidth:21.1,patientHeight:2.6,patientWidth:21.1,clinicalHeight:19,clinicalWidth:7.6,rxHeight:19,rxWidth:13.3,footerHeight:1,footerWidth:21.1,pageHeight:29.6,pageWidth:21.3};
 let pageLayout={...pageLayoutDefaults,...((await getMeta("prescriptionPageLayout"))||{})};
 const pageLayoutCard=panel("Page Setup · Print dimensions","Centimetre-based layout controls. Values are saved on this device and used in print preview.");
 const pageLayoutGrid=node("div","clinical-grid rx-page-layout-grid");
 const pageLayoutFields={};
 [["headerHeight","Header height (1)"],["headerWidth","Header width (1)"],["patientHeight","Patient info height (2)"],["patientWidth","Patient info width (2)"],["clinicalHeight","Clinical section height (3)"],["clinicalWidth","Clinical section width (3)"],["rxHeight","Prescription area height (4)"],["rxWidth","Prescription area width (4)"],["footerHeight","Footer height (5)"],["footerWidth","Footer width (5)"],["pageHeight","Full page height (6)"],["pageWidth","Full page width (6)"]].forEach(([key,label])=>{const w=field(label,"rxPage_"+key,"number","cm");const input=w.querySelector("input");input.step="0.1";input.min="0.5";input.max="50";input.value=String(pageLayout[key]);pageLayoutFields[key]=input;pageLayoutGrid.append(w)});
 const savePageLayout=btn("Save page dimensions","primary",async()=>{const next={};Object.keys(pageLayoutDefaults).forEach(k=>{const v=Number(pageLayoutFields[k].value);if(!Number.isFinite(v)||v<0.5||v>50){msg(pageLayoutCard,"Enter valid dimensions between 0.5 and 50 cm.");return}next[k]=v});if(Object.keys(next).length!==12)return;pageLayout=next;await setMeta({key:"prescriptionPageLayout",...pageLayout,updatedAt:new Date().toISOString()});msg(pageLayoutCard,"Page dimensions saved on this device.")});
 pageLayoutCard.classList.add("rx-page-layout-card");pageLayoutCard.append(pageLayoutGrid,savePageLayout);
 padCard.classList.add("rx-pad-card");padCard.append(padGrid,printSelection,pageLayoutCard);editor.append(padCard);
 const templateCard=panel("Reusable clinical templates","Save and reuse C/C, O/E, I/X, advice, treatment, diagnosis, history, notes, dose and duration text. Stored on this device.");
 const templateGrid=node("div","clinical-grid");
 const templateCategory=selectField("Template category","rxTemplateCategory",[["cc","C/C"],["oe","O/E"],["ix","I/X"],["advice","Advice"],["treatment","Treatment plan"],["diagnosis","Diagnosis"],["pastHistory","Past history"],["presentHistory","Present history"],["drugHistory","Drug history"],["notes","Notes"],["dose","Dose"],["duration","Duration"],["refer","Refer"],["drug","Drug text"],["prescription","Prescription text"],["otNotes","OT Notes"],["salientFeatures","Salient Features"],["history","History"],["medicalCertificate","Medical Certificate"],["others","Others"]]);templateGrid.append(templateCategory);
 const templateTitleWrap=field("Template name","rxTemplateTitle","text","e.g. Fever assessment");templateGrid.append(templateTitleWrap);const templateTitle=templateTitleWrap.querySelector("input");
 const templateTextWrap=field("Template text","rxTemplateText","textarea","Enter reusable text");templateGrid.append(templateTextWrap);const templateText=templateTextWrap.querySelector("textarea");
 const templatePick=selectField("Saved templates","rxTemplatePick",[["","Choose a template"]]);templateGrid.append(templatePick);
 const templateStatus=node("p","subtle","Templates are saved in this browser's local database.");
 let rxTemplatesData=await getMeta("prescriptionTemplates");let rxTemplates=Array.isArray(rxTemplatesData?.items)?rxTemplatesData.items:[];
 const drawTemplateOptions=()=>{const sel=templatePick.querySelector("select"),cat=templateCategory.querySelector("select").value,current=sel.value;sel.replaceChildren();const first=node("option","","Choose a template");first.value="";sel.append(first);rxTemplates.filter(t=>t.category===cat).forEach(t=>{const o=node("option","",t.name);o.value=String(t.id);sel.append(o)});if([...sel.options].some(o=>o.value===current))sel.value=current};
 drawTemplateOptions();templateCategory.querySelector("select").addEventListener("change",drawTemplateOptions);
 const saveTemplateBtn=btn("Save template","secondary",async()=>{const name=templateTitle.value.trim(),content=templateText.value.trim(),category=templateCategory.querySelector("select").value;if(!name||!content){templateStatus.textContent="Enter a template name and text.";return}const existing=rxTemplates.find(t=>t.category===category&&t.name.toLowerCase()===name.toLowerCase());if(existing){existing.content=content;existing.updatedAt=new Date().toISOString()}else rxTemplates.push({id:"tpl-"+Date.now()+"-"+Math.random().toString(36).slice(2,7),category,name,content,createdAt:new Date().toISOString()});await setMeta({key:"prescriptionTemplates",items:rxTemplates,updatedAt:new Date().toISOString()});drawTemplateOptions();templateStatus.textContent="Template saved on this device."});
 const applyTemplateBtn=btn("Insert template","primary",()=>{const t=rxTemplates.find(x=>String(x.id)===templatePick.querySelector("select").value);if(!t){templateStatus.textContent="Choose a saved template.";return}const map={cc:complaint,oe:examination,ix:investigations,advice,treatment:advice,diagnosis,pastHistory:contextFields.pastHistory,presentHistory:contextFields.presentHistory,drugHistory:contextFields.drugHistory,notes:contextFields.notes};if(map[t.category]){const target=map[t.category];target.value=target.value.trim()?target.value.trim()+"\n"+t.content:t.content;target.dispatchEvent(new Event("input",{bubbles:true}));templateStatus.textContent=t.name+" inserted."}else if(padTabDefinitions.some(x=>x[0]===t.category)){const current=padTexts[t.category]||"";padTexts[t.category]=current+(current?"<p></p>":"")+t.content.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/\n/g,"<br>");if(activePadTab===t.category)richEditor.innerHTML=padTexts[t.category];templateStatus.textContent=t.name+" inserted into "+t.category+" tab."}else if(t.category==="dose"||t.category==="duration"){const target=lastRxField;if(target&&target.dataset.rx===(t.category==="dose"?"dose":"duration")){target.value=t.content;target.dispatchEvent(new Event("input",{bubbles:true}));templateStatus.textContent=t.name+" inserted."}else templateStatus.textContent="Focus a medicine Dose or Duration field first, then insert the template."}});
 const deleteTemplateBtn=btn("Delete template","small-btn danger-btn",async()=>{const id=templatePick.querySelector("select").value;if(!id)return;rxTemplates=rxTemplates.filter(t=>String(t.id)!==id);await setMeta({key:"prescriptionTemplates",items:rxTemplates,updatedAt:new Date().toISOString()});drawTemplateOptions();templateStatus.textContent="Template deleted."});
 templateCard.classList.add("rx-template-card");templateCard.append(templateGrid,saveTemplateBtn,applyTemplateBtn,deleteTemplateBtn,templateStatus);editor.append(templateCard);
 const medicineCard=panel("Medicine orders (Rx)","Add multiple medicines. Search the local Bangladesh catalogue by brand, generic or indication; manual entry is also allowed.");
 const itemsBox=node("div","rx-medicine-list");const itemForms=[];let lastRxField=null;
 const drugTemplates=prescriptions.filter(rx=>Array.isArray(rx.items)&&rx.items.length);
 const drugTemplateWrap=selectField("Get Drug Template","rxDrugTemplate",[["","Select a saved prescription template"],...drugTemplates.map(rx=>[String(rx.id),(rx.patientSnapshot?.name||names.get(String(rx.patientId))||"Patient")+" · "+(rx.date||"")+" · "+rx.items.length+" medicines"])]);
 const applyDrugTemplate=btn("Get Drug Template","secondary",()=>{const source=drugTemplates.find(rx=>String(rx.id)===drugTemplateWrap.querySelector("select").value);if(!source){msg(medicineCard,"Select a saved prescription to load its medicine template.");return}itemForms.splice(0).forEach(x=>x.remove());source.items.forEach(item=>addItem(item));saveStatus.textContent="Drug template loaded — review every medicine before saving";});
 medicineCard.append(drugTemplateWrap,applyDrugTemplate);
 const addItem=(data={})=>{
  const item=prescriptionItemRow(w=>{const i=itemForms.indexOf(w);if(i>=0)itemForms.splice(i,1);w.remove();saveStatus.textContent="Unsaved changes"});
  itemForms.push(item);itemsBox.append(item);
  const itemHead=item.querySelector(".card-head");
  itemHead.append(btn("↑","small-btn",()=>{const i=itemForms.indexOf(item);if(i>0){const prev=itemForms[i-1];itemsBox.insertBefore(item,prev);itemForms.splice(i,1);itemForms.splice(i-1,0,item);markDirty()}}),btn("↓","small-btn",()=>{const i=itemForms.indexOf(item);if(i>=0&&i<itemForms.length-1){const next=itemForms[i+1];itemsBox.insertBefore(next,item);itemForms.splice(i,1);itemForms.splice(i+1,0,item);markDirty()}}),btn("Duplicate","small-btn",()=>{const copy=item._read();const clone=addItem(copy);itemsBox.insertBefore(clone,item.nextSibling);const oldIndex=itemForms.indexOf(item);itemForms.splice(itemForms.indexOf(clone),1);itemForms.splice(oldIndex+1,0,clone);markDirty()}));
  item.querySelectorAll("input,select").forEach(input=>{input.addEventListener("input",markDirty);input.addEventListener("change",markDirty);input.addEventListener("focus",()=>{lastRxField=input})});
  if(data){item.querySelectorAll("input[data-rx],select[data-rx]").forEach(input=>{input.value=data[input.dataset.rx]||input.value})}
  return item;
 };
 addItem();const addMedicine=btn("＋ Add another medicine","secondary",()=>{addItem();saveStatus.textContent="Unsaved changes"});medicineCard.classList.add("rx-medicine-card");medicineCard.append(itemsBox,addMedicine);editor.append(medicineCard);
 const actionBar=node("div","form-actions rx-main-actions");
 const previewBtn=btn("Preview","secondary",previewCurrent);
 const saveBtn=node("button","primary","Save prescription");saveBtn.type="button";
 const savePrintBtn=btn("Save & print","secondary",()=>saveCurrent(true,false));
 const savePrintBlankBtn=btn("Save & print without header","secondary",()=>saveCurrent(true,true));
 const resetBtn=btn("New / clear editor","secondary",()=>{if(!confirm("Clear the current editor and start a new prescription? Unsaved changes will be lost."))return;resetEditor()});
 actionBar.append(previewBtn,saveBtn,savePrintBtn,savePrintBlankBtn,resetBtn);editor.append(actionBar);
 const diagnosisSuggestions=panel("Previous diagnosis suggestions","Suggestions from this device's saved records only.");
 const suggestionBox=node("div","");diagnosisSuggestions.append(suggestionBox);
 const clinicalRecords=await getAll("clinicalRecords");
 const suggestionValues=[...clinicalRecords.map(x=>x.finalDiagnosis||x.provisional),...prescriptions.map(x=>x.diagnosis)].map(x=>String(x||"").trim()).filter(Boolean);
 [...new Set(suggestionValues)].slice(0,16).forEach(value=>{const b=btn(value,"small-btn",()=>{diagnosis.value=value;saveStatus.textContent="Unsaved changes"});b.style.margin="3px";suggestionBox.append(b)});
 diagnosisSuggestions.classList.add("rx-diagnosis-suggestions");editor.append(diagnosisSuggestions);section.append(editor);
 function markDirty(){saveStatus.textContent="Unsaved changes"}
 [date,appointmentDate,doctor,complaint,examination,diagnosis,investigations,advice,followup,printHeader].forEach(el=>el.addEventListener("input",markDirty));
 [templateWrap,languageWrap,padProfileWrap,printModeWrap,paperWrap].forEach(w=>w.querySelector("select").addEventListener("change",markDirty));
 patientSelect.addEventListener("change",async()=>{
  history.replaceChildren();const p=patients.find(x=>String(x.id)===patientSelect.value);
  if(!p){currentVisitNo=null;patientSummary.textContent="Choose a patient to see demographics, allergies and visit history.";return}
  const visitRows=(await getAll("visits")).filter(v=>String(v.patientId)===String(p.id)).sort((a,b)=>String(b.date||"").localeCompare(String(a.date||"")));
  currentVisitNo=visitRows.length+1;
  patientSummary.textContent=[p.name,"ID: "+p.id,p.regNo||"",p.age?p.age+" years":"",p.gender||"",p.phone||"",p.address||"","Visit No. "+currentVisitNo,"Last visit: "+(visitRows[0]?.date||"First visit"),p.allergies?"Allergies: "+p.allergies:""].filter(Boolean).join(" · ");
  const records=clinicalRecords.filter(x=>String(x.patientId)===String(p.id)).sort((a,b)=>String(b.date||"").localeCompare(String(a.date||""))).slice(0,5);
  history.append(node("strong","","Previous clinical history"));
  if(!records.length){history.append(node("div","subtle","No previous clinical records."));}
  records.forEach(r=>{const line=node("div","patient-meta",[r.date,r.complaints,r.finalDiagnosis||r.provisional,r.plan].filter(Boolean).join(" · "));line.style.padding="5px 0";history.append(line)});
  const prior=prescriptions.filter(rx=>String(rx.patientId)===String(p.id)).sort((a,b)=>String(b.date||"").localeCompare(String(a.date||""))).slice(0,3);
  if(prior.length){history.append(node("strong","","Previous prescriptions"));prior.forEach(rx=>history.append(node("div","patient-meta",[rx.date,rx.diagnosis,(rx.items||[]).length+" medicine(s)"].filter(Boolean).join(" · "))));history.append(btn("Load latest prescription","small-btn",()=>loadPrescription(prior[0])))}
 });
 function setValue(el,value){el.value=value??""}
 function resetEditor(){
  editingId=null;currentVisitNo=null;modeLabel.textContent="NEW PRESCRIPTION";saveBtn.textContent="Save prescription";saveStatus.textContent="New prescription";
  patientSelect.value="";search.value="";patientSummary.textContent="Choose a patient to see demographics, allergies and visit history.";history.replaceChildren();
  [complaint,examination,diagnosis,investigations,advice,followup,...Object.values(contextFields)].forEach(el=>setValue(el,""));padTexts={};activePadTab="prescription";Object.values(padTabButtons).forEach(b=>b.classList.remove("active"));padTabButtons.prescription.classList.add("active");richEditor.innerHTML="";date.value=today();appointmentDate.value="";templateWrap.querySelector("select").value="general";languageWrap.querySelector("select").value="en";
  doctor.value=[practice?.doctor,practice?.qualification,practice?.bmdc?"BMDC Reg. "+practice.bmdc:""].filter(Boolean).join(" · ");
  padProfileSelect.value=String(defaultChamber?.id||padProfiles[0].id);applyPadProfile();printModeWrap.querySelector("select").value="header";paperWrap.querySelector("select").value="A4";
  itemForms.splice(0).forEach(x=>x.remove());addItem();
  Object.keys(printSections).forEach(k=>{printSections[k]=true;if(printSectionControls[k])printSectionControls[k].checked=true});
 }
 function loadPrescription(rx){
  editingId=rx.id;modeLabel.textContent="EDITING SAVED PRESCRIPTION";saveBtn.textContent="Update prescription";saveStatus.textContent="Editing saved prescription";
  fillPatients("",rx.patientId);patientSelect.value=String(rx.patientId||"");date.value=rx.date||today();appointmentDate.value=rx.appointmentDate||"";templateWrap.querySelector("select").value=rx.template||"general";languageWrap.querySelector("select").value=rx.language||"en";
  doctor.value=rx.doctor||"";complaint.value=rx.complaints||"";examination.value=rx.examination||"";diagnosis.value=rx.diagnosis||"";
  investigations.value=rx.investigations||"";advice.value=rx.advice||"";followup.value=rx.followup||"";padTexts={...(rx.richTextPanels||{}),prescription:rx.richTextPanels?.prescription||rx.richTextHtml||""};activePadTab="prescription";Object.entries(padTabButtons).forEach(([k,b])=>b.classList.toggle("active",k==="prescription"));richEditor.innerHTML=sanitizeRichHtml(padTexts.prescription||"");
  Object.entries(contextFields).forEach(([key,el])=>{el.value=rx[key]??""});
  const profileId=rx.chamberProfileId||defaultChamber?.id||padProfiles[0].id;
  padProfileSelect.value=String(padProfiles.some(p=>String(p.id)===String(profileId))?profileId:padProfiles[0].id);applyPadProfile();
  if(rx.header!==undefined)printHeader.value=rx.header||"";
  activePadFooter=rx.footer||activePadFooter;printModeWrap.querySelector("select").value=rx.printHeaderEnabled===false?"blank":"header";paperWrap.querySelector("select").value=rx.paperSize||"A4";
  Object.keys(printSections).forEach(k=>{printSections[k]=rx.printSections?.[k]!==false;if(printSectionControls[k])printSectionControls[k].checked=printSections[k]});
  itemForms.splice(0).forEach(x=>x.remove());(rx.items?.length?rx.items:[{}]).forEach(item=>addItem(item));
  currentVisitNo=rx.visitNo||null;
  patientSummary.textContent=[rx.patientSnapshot?.name||names.get(String(rx.patientId))||"Patient","Patient ID: "+rx.patientId,rx.patientSnapshot?.regNo||"",rx.patientSnapshot?.age?rx.patientSnapshot.age+" years":"",rx.patientSnapshot?.gender||"",rx.patientSnapshot?.phone||"",rx.patientSnapshot?.address||"",rx.visitNo?"Visit No. "+rx.visitNo:""].filter(Boolean).join(" · ");
  history.replaceChildren();history.append(node("span","subtle","Editing the saved prescription. Existing patient and clinical records are unchanged."));
  editor.scrollIntoView({behavior:"smooth",block:"start"});
 }
 function previewCurrent(){
  const patientId=Number(patientSelect.value);if(!patientId){msg(editor,"Select a patient before previewing.");return}
  const selectedPatient=patients.find(p=>Number(p.id)===patientId);
  const items=itemForms.map(w=>w._read()).filter(x=>Object.values(x).some(Boolean));
  const previewRecord={patientId,visitNo:currentVisitNo||1,date:date.value||today(),appointmentDate:appointmentDate.value,template:templateWrap.querySelector("select").value,language:languageWrap.querySelector("select").value,doctor:doctor.value,header:printHeader.value,footer:activePadFooter,paperSize:paperWrap.querySelector("select").value,pageLayout:{...pageLayout},printHeaderEnabled:printModeWrap.querySelector("select").value==="header",printSections:{...printSections},chamberProfileId:padProfileSelect.value,chamberName:(padProfiles.find(x=>String(x.id)===padProfileSelect.value)||{}).name||"",patientSnapshot:{name:selectedPatient?.name||"",age:selectedPatient?.age||"",gender:selectedPatient?.gender||"",phone:selectedPatient?.phone||"",address:selectedPatient?.address||"",regNo:selectedPatient?.regNo||"",patientId},complaints:complaint.value,examination:examination.value,diagnosis:diagnosis.value,investigations:investigations.value,advice:advice.value,followup:followup.value,richTextHtml:sanitizeRichHtml(padTabDefinitions.map(([k,label])=>{const html=k===activePadTab?richEditor.innerHTML:(padTexts[k]||"");return html?("<section><h3>"+label+"</h3>"+html+"</section>"):""}).join("")),richTextPanels:Object.fromEntries(Object.entries({...padTexts,[activePadTab]:richEditor.innerHTML}).map(([k,v])=>[k,sanitizeRichHtml(v)])),...Object.fromEntries(Object.entries(contextFields).map(([key,el])=>[key,el.value.trim()])),items,printSections:{...printSections}};
  printPrescription(previewRecord,selectedPatient||previewRecord.patientSnapshot,null,false);
 }
 async function saveCurrent(andPrint=false,withoutHeader=false){
  const printWindow=andPrint?window.open("","_blank"):null;
  if(andPrint&&!printWindow){alert("Allow pop-ups for printing. Please enable pop-ups and try again.");return}
  const patientId=Number(patientSelect.value);if(!patientId){if(printWindow)printWindow.close();msg(editor,"Select a patient before saving.");return}
  const items=itemForms.map(w=>w._read()).filter(x=>Object.values(x).some(Boolean));
  if(!items.length&&!advice.value.trim()){if(printWindow)printWindow.close();msg(editor,"Add at least one medicine or enter a non-drug management plan.");return}
  const selectedPatient=patients.find(p=>Number(p.id)===patientId);
  const old=editingId?prescriptions.find(x=>Number(x.id)===Number(editingId)):null;
  const record={...(old||{}),...(editingId?{id:editingId}:{}),patientId,visitNo:currentVisitNo||old?.visitNo||1,date:date.value||today(),appointmentDate:appointmentDate.value,template:templateWrap.querySelector("select").value,language:languageWrap.querySelector("select").value,doctor:doctor.value,header:printHeader.value,footer:activePadFooter,paperSize:paperWrap.querySelector("select").value,pageLayout:{...pageLayout},printHeaderEnabled:withoutHeader?false:printModeWrap.querySelector("select").value==="header",printSections:{...printSections},chamberProfileId:padProfileSelect.value,chamberName:(padProfiles.find(x=>String(x.id)===padProfileSelect.value)||{}).name||"",patientSnapshot:{name:selectedPatient?.name||"",age:selectedPatient?.age||"",gender:selectedPatient?.gender||"",phone:selectedPatient?.phone||"",address:selectedPatient?.address||"",regNo:selectedPatient?.regNo||"",patientId},complaints:complaint.value,examination:examination.value,diagnosis:diagnosis.value,investigations:investigations.value,advice:advice.value,followup:followup.value,richTextHtml:sanitizeRichHtml(padTabDefinitions.map(([k,label])=>{const html=k===activePadTab?richEditor.innerHTML:(padTexts[k]||"");return html?("<section><h3>"+label+"</h3>"+html+"</section>"):""}).join("")),richTextPanels:Object.fromEntries(Object.entries({...padTexts,[activePadTab]:richEditor.innerHTML}).map(([k,v])=>[k,sanitizeRichHtml(v)])),...Object.fromEntries(Object.entries(contextFields).map(([key,el])=>[key,el.value.trim()])),items,updatedAt:new Date().toISOString(),createdAt:old?.createdAt||new Date().toISOString()};
  try{await save("prescriptions",record);saveStatus.textContent=editingId?"Prescription updated":"Prescription saved";const shouldPrint=andPrint;if(shouldPrint)printPrescription(record,selectedPatient||record.patientSnapshot,printWindow);await renderAll()}catch(error){if(printWindow)printWindow.close();msg(editor,"Could not save prescription: "+(error.message||"database error"))}
 }
 saveBtn.addEventListener("click",()=>saveCurrent(false));
 const historyCard=panel("Saved prescriptions","Search, reopen and edit an existing prescription, duplicate it, or print it.");
 const historySearch=node("input","search");historySearch.placeholder="Search by patient name, mobile, diagnosis or date";historyCard.append(historySearch);
 const historyList=node("div","");historyCard.append(historyList);
 const renderSaved=()=>{
  const q=historySearch.value.trim().toLowerCase();
  const filtered=prescriptions.filter(rx=>[names.get(String(rx.patientId)),rx.patientSnapshot?.name,rx.patientSnapshot?.phone,rx.diagnosis,rx.date,rx.template].join(" ").toLowerCase().includes(q));
  makeList(historyList,filtered,"No saved prescriptions found.",rx=>cardRow((names.get(String(rx.patientId))||rx.patientSnapshot?.name||"Unknown patient")+" · "+(rx.date||""),[rx.diagnosis||rx.template||"Clinical prescription",(rx.items||[]).length+" medicine order(s)",rx.updatedAt?"Updated: "+String(rx.updatedAt).slice(0,10):""].filter(Boolean).join(" · "),[
   btn("Edit","small-btn primary",()=>loadPrescription(rx)),
   btn("Duplicate","small-btn",()=>{const copy={...rx};delete copy.id;loadPrescription(copy);editingId=null;modeLabel.textContent="NEW COPY";saveBtn.textContent="Save copy";saveStatus.textContent="Editing a duplicate; original remains unchanged"}),
   btn("Print","small-btn",()=>printPrescription(rx,patients.find(p=>String(p.id)===String(rx.patientId))||rx.patientSnapshot||{name:"Patient"})),
   btn("Delete","small-btn danger-btn",async()=>{if(confirm("Delete this saved prescription? Patient and clinical records will not be deleted.")){await remove("prescriptions",rx.id);await renderAll()}})
  ]));
 };
 historySearch.addEventListener("input",renderSaved);renderSaved();section.append(historyCard);

}
function printPrescription(rx,patient,existingWindow=null,autoPrint=true){
 const patientData=typeof patient==="string"?{name:patient}:patient||rx.patientSnapshot||{};
 const w=existingWindow||window.open("","_blank");if(!w){alert("Allow pop-ups to print. On iPad, use Share → Print if the print sheet does not open automatically.");return}
 const safe=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 const bn=rx.language==="bn";
 const labels=bn?{title:"চিকিৎসাপত্র",patient:"রোগীর নাম",date:"তারিখ",age:"বয়স",diagnosis:"রোগ নির্ণয়",cc:"প্রধান অভিযোগ",oe:"পরীক্ষা",history:"পূর্ববর্তী ইতিহাস",present:"বর্তমান ইতিহাস",notes:"নোট",vitals:"শারীরিক পরিমাপ",systems:"শারীরিক পরীক্ষা",tests:"পরীক্ষা-নিরীক্ষা",medicine:"ওষুধ",dose:"মাত্রা",route:"পথ",frequency:"সেবনবিধি",duration:"সময়কাল",instruction:"নির্দেশনা",advice:"পরামর্শ",followup:"পরবর্তী সাক্ষাৎ",signature:"চিকিৎসকের স্বাক্ষর"}:{title:"MEDICAL PRESCRIPTION",patient:"Patient",date:"Date",age:"Age",diagnosis:"Diagnosis",cc:"Chief complaints",oe:"Examination",history:"Medical history",present:"Present history",notes:"Notes",vitals:"Vitals",systems:"Systemic examination",tests:"Investigations",medicine:"Medicine",dose:"Dose",route:"Route",frequency:"Frequency",duration:"Duration",instruction:"Instructions",advice:"Advice",followup:"Follow-up",signature:"Doctor's signature"};
 const selected=rx.printSections||{};const include=k=>selected[k]!==false;const items=rx.items||[];
 const rows=items.map((m,i)=>"<tr><td>"+(i+1)+"</td><td><b>"+safe(m.medicine||m.generic_brand||"")+"</b><br>"+safe([m.type,m.generic,m.strength,m.form,m.manufacturer].filter(Boolean).join(" · "))+"</td><td>"+safe(m.dose||"")+"</td><td>"+safe(m.route||"")+"</td><td>"+safe(m.frequency||"")+"</td><td>"+safe(m.duration||"")+"</td><td>"+safe([m.foodTiming,m.instructions].filter(Boolean).join(" · "))+"</td></tr>").join("");
 const section=(label,value)=>value?"<section><b>"+label+":</b><div>"+safe(value).replace(/\n/g,"<br>")+"</div></section>":"";
 const history=[rx.pastHistory&&"Past medical history: "+rx.pastHistory,rx.surgicalHistory&&"Past surgical history: "+rx.surgicalHistory,rx.drugHistory&&"Drug history: "+rx.drugHistory,rx.allergies&&"Allergies: "+rx.allergies].filter(Boolean).join("\n");
 const vitals=[rx.bp&&"BP: "+rx.bp,rx.pulse&&"Pulse: "+rx.pulse,rx.temperature&&"Temperature: "+rx.temperature,rx.respiratoryRate&&"RR: "+rx.respiratoryRate,rx.spo2&&"SpO₂: "+rx.spo2,rx.weight&&"Weight: "+rx.weight+" kg",(rx.heightFeet||rx.heightInch)?("Height: "+(rx.heightFeet||0)+" ft "+(rx.heightInch||0)+" in"):rx.height&&"Height: "+rx.height+" cm",rx.bmi&&"BMI: "+rx.bmi,rx.insulin&&"Insulin: "+rx.insulin,rx.zScore&&"Z-Score: "+rx.zScore,rx.bmr&&"BMR: "+rx.bmr,include("edd")&&rx.edd&&"EDD: "+rx.edd,rx.idealWeight&&"Ideal weight: "+rx.idealWeight,rx.weightClass&&"Weight class: "+rx.weightClass].filter(Boolean).join(" · ");
 const systems=[rx.general&&"General: "+rx.general,rx.cvs&&"CVS: "+rx.cvs,rx.heart&&"Heart: "+rx.heart,rx.lungs&&"Lungs: "+rx.lungs,rx.respiratory&&"Respiratory: "+rx.respiratory,rx.abdomen&&"Abdomen: "+rx.abdomen,rx.cns&&"CNS: "+rx.cns,rx.anaemia&&"Anaemia: "+rx.anaemia,rx.jaundice&&"Jaundice: "+rx.jaundice,rx.cyanosis&&"Cyanosis: "+rx.cyanosis,rx.oedema&&"Oedema: "+rx.oedema].filter(Boolean).join("\n");
 const richBox=document.createElement("div");richBox.innerHTML=String(rx.richTextHtml||"");richBox.querySelectorAll("script,style,iframe,object,svg,math,form,input,button").forEach(el=>el.remove());richBox.querySelectorAll("*").forEach(el=>Array.from(el.attributes).forEach(a=>{if(a.name!=="style")el.removeAttribute(a.name);else if(/url|expression|javascript/i.test(a.value))el.removeAttribute("style")}));const safeRich=richBox.innerHTML;
 const header=rx.printHeaderEnabled===false?"":(rx.header?"<h1>"+safe(rx.header)+"</h1>":"")+"<h2>"+labels.title+"</h2>";
 const layout={headerHeight:5.7,headerWidth:21.1,patientHeight:2.6,patientWidth:21.1,clinicalHeight:19,clinicalWidth:7.6,rxHeight:19,rxWidth:13.3,footerHeight:1,footerWidth:21.1,pageHeight:29.6,pageWidth:21.3,...(rx.pageLayout||{})};
 const cm=k=>Math.max(.5,Math.min(50,Number(layout[k])||1))+"cm";
 const printHtml=`<!doctype html><html lang="${bn?"bn":"en"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${labels.title}</title>
 <style>
 @page{size:${safe(rx.paperSize||"A4")} portrait;margin:0}
 *{box-sizing:border-box}body{font:12px Arial,'Noto Sans Bengali',sans-serif;color:#111;margin:0;width:${cm("pageWidth")};min-height:${cm("pageHeight")};padding:0;overflow-wrap:anywhere}
 .header{width:${cm("headerWidth")};height:${cm("headerHeight")};min-height:${cm("headerHeight")};text-align:center;border:1px solid #999;padding:8px;margin:0 auto 2mm;overflow:hidden}
 .header h1{font-size:18px;margin:0 0 5px}.header h2{font-size:16px;margin:3px}
 .patient{display:flex;justify-content:space-between;gap:8px;width:${cm("patientWidth")};height:${cm("patientHeight")};min-height:${cm("patientHeight")};border:1px solid #aaa;padding:5px;margin:0 auto 2mm;overflow:hidden}
 .print-columns{display:grid;grid-template-columns:${cm("clinicalWidth")} ${cm("rxWidth")};gap:2mm;width:${cm("pageWidth")};margin:0 auto;align-items:start}
 .clinical{width:${cm("clinicalWidth")};height:${cm("clinicalHeight")};min-height:${cm("clinicalHeight")};border:1px solid #aaa;padding:5px;overflow:hidden}
 .rx-main{width:${cm("rxWidth")};height:${cm("rxHeight")};min-height:${cm("rxHeight")};border:1px solid #aaa;padding:6px;overflow:hidden}
 section{margin:5px 0;white-space:normal;overflow-wrap:anywhere}table{width:100%;border-collapse:collapse;margin-top:8px;font-size:10px}th,td{border:1px solid #888;padding:4px;text-align:left;vertical-align:top}th{background:#eee}
 .sign{margin-top:18px;text-align:right;white-space:pre-line}.muted{color:#555;font-size:10px}.rx-rich{margin-top:8px}.rx-rich *{max-width:100%}
 .footer{width:${cm("footerWidth")};height:${cm("footerHeight")};min-height:${cm("footerHeight")};margin:2mm auto 0;text-align:center;overflow:hidden;font-size:10px}
 @media print{button{display:none}}
 </style></head><body>
 <header class="header">${header}</header>
 <div class="patient"><div><b>${labels.patient}:</b> ${safe(patientData.name||"Patient")}<br>${safe(patientData.age?labels.age+": "+patientData.age:"")} ${safe(patientData.gender||"")}<br>${safe(patientData.phone||"")}<br>${safe(patientData.regNo||"")}<br>Patient ID: ${safe(patientData.id||patientData.patientId||rx.patientId||"")}${rx.visitNo?"<br>Visit No.: "+safe(rx.visitNo):""}</div><div><b>${labels.date}:</b> ${safe(rx.date)}${rx.appointmentDate?"<br>Appointment: "+safe(rx.appointmentDate):""}<br>${safe(patientData.address||"")}</div></div>
 <div class="print-columns"><div class="clinical">
 ${section(labels.history,include("pastHistory")?history:"")}${section(labels.present,include("presentHistory")?rx.presentHistory:"")}${section(labels.vitals,vitals)}${section(labels.systems,systems)}${section(labels.cc,rx.complaints)}${section(labels.oe,rx.examination)}${section(labels.diagnosis,rx.diagnosis)}${section(labels.tests,rx.investigations)}
 </div><div class="rx-main"><b style="font-size:20px">Rx.</b>
 <table><thead><tr><th>#</th><th>${labels.medicine}</th><th>${labels.dose}</th><th>${labels.route}</th><th>${labels.frequency}</th><th>${labels.duration}</th><th>${labels.instruction}</th></tr></thead><tbody>${rows}</tbody></table>
 ${section(labels.advice,rx.advice)}${safeRich?"<section class='rx-rich'>"+safeRich+"</section>":""}${section(labels.notes,include("notes")?rx.notes:"")}${section(labels.followup,rx.followup)}
 <div class="sign">${safe(rx.doctor||"")}<br>${labels.signature}</div></div></div>
 <div class="footer">${safe(rx.footer||"")}</div>
 <script>${autoPrint?"window.onload=()=>window.print()":"window.onload=()=>{}"}<\/script></body></html>`;
 w.document.write(printHtml);
 w.document.close();
}

async function renderMedicines(){
 const s=setupSection("medicines","Medicine Database","Bangladesh registered medicine index plus your personal entries.");
 const registry=panel("Bangladesh registered medicine index","DGDA-derived BDMedData snapshot · December 2025");
 const status=node("p","subtle");
 const imported=await countStore("medicineCatalogue");
 const meta=await getMeta("medicineCatalogueImport");
 status.textContent=imported?(meta?"Imported "+imported.toLocaleString()+" records · Snapshot "+meta.snapshotDate:"Partial import: "+imported.toLocaleString()+" records saved."):"No national catalogue imported yet. Download size is approximately 15 MB.";
 const importBtn=btn("Download / re-import medicine catalogue","primary",async()=>{await importMedicineCatalogue(status,importBtn);await renderMedicines()});
 registry.append(status,importBtn,node("p","notice","The downloadable dataset contains 51,755 registered product records: 35,015 Allopathic, 8,263 Unani, 5,138 Ayurvedic, 2,481 Homeopathic / Biochemic and 858 Herbal. This is a December 2025 snapshot, not a live update. The DGHS FHIR guide dated 2026-10-12 separately references 39,196 DGDA finished-product concepts; that is a different terminology extract and is not imported here. Curex reported 68,800 listed brand records on 2026-11-24 (41,775 carried a DGDA registration number); no open bulk download/licence was identified, so those records are not copied here. Listed prices may be outdated; verify current price and registration before use. Human and veterinary products are labelled separately."));
 const source=node("a","subtle","BDMedData source, methods and licence");source.href="https://ccds.ai/projects/BDMedData";source.target="_blank";source.rel="noopener noreferrer";source.style.display="inline-block";source.style.marginTop="8px";registry.append(source);const live=node("a","subtle","Open Curex live brand directory (not imported)");live.href="https://curex.bd/brands";live.target="_blank";live.rel="noopener noreferrer";live.style.display="block";live.style.marginTop="6px";registry.append(live);const official=node("a","subtle","DGHS FHIR registered-drug terminology reference");official.href="https://fhir.dghs.gov.bd/core/0.4.7/ValueSet-dgda-registered-drugs.html";official.target="_blank";official.rel="noopener noreferrer";official.style.display="block";official.style.marginTop="6px";registry.append(official);s.append(registry);
 const search=node("input","search");search.placeholder="Search brand, generic, strength, company or DAR";search.style.margin="14px 0";s.append(search);
 const filter=selectField("Medicine system","catalogueSystem",[["allopathic","Allopathic (default)"],["all","All systems"],["ayurvedic","Ayurvedic"],["herbal","Herbal"],["homeopathic_and_biochemic","Homeopathic / Biochemic"],["unani","Unani"]]);filter.style.marginBottom="12px";s.append(filter);
 const results=panel("National catalogue search","Up to 50 matching products");const resultArea=node("div","");results.append(resultArea);s.append(results);
 async function drawCatalogue(){
  const q=search.value.trim();resultArea.replaceChildren();
  if(imported===0&&!(await countStore("medicineCatalogue"))){resultArea.append(node("div","empty","Download and import the catalogue first."));return}
  if(q.length<2){resultArea.append(node("div","empty","Enter at least 2 characters to search the national catalogue."));return}
  const found=await findCatalogue(q,filter.querySelector("select").value,50);
  if(!found.length){resultArea.append(node("div","empty","No matching registered products found. Try a shorter brand or generic name."));return}
  resultArea.append(node("p","subtle","Showing "+found.length+" matching result(s), maximum 50."));
  found.forEach(m=>{
   const metaParts=[m.generic,m.strength,m.form,m.manufacturer,m.priceBDT?"Listed price: ৳"+m.priceBDT:"",m.useFor?"Use: "+m.useFor:"",m.dar?"DAR: "+m.dar:"",m.systemName!=="Allopathic"?m.systemName:""].filter(Boolean);
   resultArea.append(cardRow((m.brand||m.generic||"Unnamed product")+(m.strength?" · "+m.strength:""),metaParts.join(" · "),[]));
  });
 }
 let timer;search.addEventListener("input",()=>{clearTimeout(timer);timer=setTimeout(()=>drawCatalogue().catch(e=>{resultArea.replaceChildren(node("div","notice","Search error: "+e.message))}),220)});
 filter.querySelector("select").addEventListener("change",()=>drawCatalogue().catch(e=>{resultArea.replaceChildren(node("div","notice","Search error: "+e.message))}));
 await drawCatalogue();
 const wrap=node("div");s.append(wrap);
 formBox(wrap,"Add personal medicine entry","Keep your own verified notes or locally used brands",[field("Generic name *","mGeneric"),field("Brand name","mBrand"),field("Strength","mStrength"),field("Dosage form","mForm"),field("Manufacturer","mCompany"),field("Pack / price (optional)","mPrice"),field("Notes / source checked","mSource","textarea")],async()=>{if(!$("mGeneric").value.trim())throw Error("Generic name is required");await save("medicines",{generic:$("mGeneric").value.trim(),brand:$("mBrand").value.trim(),strength:$("mStrength").value.trim(),form:$("mForm").value.trim(),manufacturer:$("mCompany").value.trim(),price:$("mPrice").value.trim(),source:$("mSource").value.trim(),createdAt:new Date().toISOString()})});
 const localSearch=node("input","search");localSearch.placeholder="Search your personal entries";localSearch.style.margin="14px 0";s.append(localSearch);
 const localList=panel("My personal medicine entries","Separate from the national registry");s.append(localList);const all=await getAll("medicines");
 function drawLocal(q=""){const filtered=all.filter(m=>[m.generic,m.brand,m.manufacturer,m.strength].join(" ").toLowerCase().includes(q.toLowerCase()));makeList(localList,filtered,"No personal entries added.",m=>cardRow((m.generic||"")+" · "+(m.brand||"No brand"),[m.strength,m.form,m.manufacturer,m.price].filter(Boolean).join(" · ")+(m.source?" · Source: "+m.source:""),[btn("Delete","small-btn danger-btn",async()=>{if(confirm("Delete this personal medicine entry?")){await remove("medicines",m.id);await renderAll()}})]))}
 drawLocal();localSearch.addEventListener("input",()=>drawLocal(localSearch.value));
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
async function renderAll(){if(!ready)return;await Promise.all([renderAppointments(),renderPayments(),renderPrescriptions(),renderMedicines(),renderInvestigations(),renderReports(),renderFollowups(),updateDashboard()])}
function openProfile(id){if(typeof window.openProfile==="function")window.openProfile(id)}

async function bytesToB64(buffer){const bytes=new Uint8Array(buffer);let out="";for(let i=0;i<bytes.length;i+=0x8000)out+=String.fromCharCode(...bytes.subarray(i,i+0x8000));return btoa(out)}
function b64ToBytes(value){return Uint8Array.from(atob(value),c=>c.charCodeAt(0))}
async function blobToRecord(value){if(value instanceof Blob)return {__blob:true,type:value.type,data:await bytesToB64(await value.arrayBuffer())};return value}
async function recordFromBackup(value){if(value&&value.__blob)return new Blob([b64ToBytes(value.data)],{type:value.type||"application/octet-stream"});return value}
async function deriveBackupKey(pass,salt){const material=await crypto.subtle.importKey("raw",new TextEncoder().encode(pass),"PBKDF2",false,["deriveKey"]);return crypto.subtle.deriveKey({name:"PBKDF2",salt,iterations:310000,hash:"SHA-256"},material,{name:"AES-GCM",length:256},false,["encrypt","decrypt"])}
function downloadFile(name,content){const url=URL.createObjectURL(new Blob([content],{type:"application/json"}));const a=node("a");a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000)}
async function exportEncryptedBackup(pass){
 const names=["patients","visits","clinicalRecords","appointments","prescriptions","medicines","investigations","reports","followups","payments","appMeta"];
 const data={};for(const name of names){data[name]=(await getAll(name)).map(async x=>{const y={...x};if(y.blob)y.blob=await blobToRecord(y.blob);return y});data[name]=await Promise.all(data[name])}
 const payload={format:"PersonalMedicalSuiteEncryptedBackup",version:1,createdAt:new Date().toISOString(),stores:data};
 const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12)),key=await deriveBackupKey(pass,salt);
 const cipher=await crypto.subtle.encrypt({name:"AES-GCM",iv},key,new TextEncoder().encode(JSON.stringify(payload)));
 const envelope={format:"PMS-ENCRYPTED-BACKUP",version:1,iterations:310000,salt:await bytesToB64(salt),iv:await bytesToB64(iv),ciphertext:await bytesToB64(cipher)};
 downloadFile("personal-medical-suite-backup-"+today()+".pmsbackup",JSON.stringify(envelope));
}
async function restoreEncryptedBackup(file,pass){
 const envelope=JSON.parse(await file.text());if(envelope.format!=="PMS-ENCRYPTED-BACKUP"||envelope.version!==1)throw Error("Unsupported backup format");
 const key=await deriveBackupKey(pass,b64ToBytes(envelope.salt));let plain;
 try{plain=await crypto.subtle.decrypt({name:"AES-GCM",iv:b64ToBytes(envelope.iv)},key,b64ToBytes(envelope.ciphertext))}catch(e){throw Error("Incorrect passphrase or damaged backup")}
 const payload=JSON.parse(new TextDecoder().decode(plain));if(payload.format!=="PersonalMedicalSuiteEncryptedBackup"||payload.version!==1||!payload.stores)throw Error("Backup contents are invalid");
 const names=["patients","visits","clinicalRecords","appointments","prescriptions","medicines","investigations","reports","followups","payments","appMeta"];
 for(const name of names){if(!Array.isArray(payload.stores[name])){if(name==="payments"||name==="appMeta")payload.stores[name]=[];else throw Error("Backup is missing "+name)}}
 const restored={};for(const name of names)restored[name]=await Promise.all(payload.stores[name].map(async x=>{const y={...x};if(y.blob)y.blob=await recordFromBackup(y.blob);return y}));
 if(!confirm("Restore this encrypted backup? Existing patient, visit, clinical and module records on this device will be replaced. This cannot be undone."))return false;
 await new Promise((resolve,reject)=>{const tx=db.transaction(names,"readwrite");names.forEach(name=>{const store=tx.objectStore(name);store.clear();restored[name].forEach(record=>store.put(record))});tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||new Error("Restore aborted"))});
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
 const section=$("settings");if(!section||section.querySelector("#backupPanel"))return;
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
  db=req.result;db.onversionchange=()=>db.close();ready=true;
  try{renderPracticeSettings();renderChamberProfiles();renderBackupSettings();await renderAll();if(typeof refresh==="function")refresh()}
  catch(e){console.error("Module initialization error",e);const status=$("status");if(status)status.textContent="Module error"}
 };
 req.onerror=()=>{const status=$("status");if(status)status.textContent="Database error"};
}
window.addEventListener("load",boot);
})();
