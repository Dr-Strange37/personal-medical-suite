(()=>{
"use strict";
const DB_NAME="PersonalMedicalSuite", DB_VERSION=7;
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
 const fields=[brand,generic,strength,form,manufacturer,dar].filter(Boolean);
 const searchTerms=Array.from(new Set(fields.flatMap(x=>{const v=x.toLowerCase().trim();return [v,...v.split(/\s+/)]})));
 return {recordKey,system,systemName:systemNames[system]||system,brand,generic,strength,form,manufacturer,dar,priceBDT,priceRaw:rawPrice,useFor:String(row["Use for"]||"").trim(),searchTerms,searchText:fields.join(" ").toLowerCase(),source:"BDMedData / DGDA",snapshotDate:"2025-12"};
}
async function importMedicineCatalogue(status,button){
 button.disabled=true;button.textContent="Starting import…";status.setAttribute("role","status");status.textContent="Connecting to the Bangladesh medicine dataset…";
 try{
  const base="./data/bangladesh-medicines/";
  const mr=await fetch(base+"manifest.json");
  if(!mr.ok)throw Error("Dataset manifest could not be downloaded (HTTP "+mr.status+")");
  const manifest=await mr.json();
  let cache=null;try{if(window.caches)cache=await caches.open("medical-suite-v18")}catch(cacheError){console.warn("Offline dataset cache unavailable",cacheError)}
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
 const s=setupSection("appointments","Appointments","Schedule and track patient appointments");
 const formWrap=node("div");s.append(formWrap);
 formBox(formWrap,"New appointment","Local appointment scheduler",[selectField("Patient *","aPatient",[]),field("Date *","aDate","date"),field("Time","aTime","time"),selectField("Status","aStatus",[["scheduled","Scheduled"],["arrived","Arrived"],["completed","Completed"],["cancelled","Cancelled"]]),field("Reason / department","aReason")],async f=>{if(!$("aPatient").value||!$("aDate").value)throw Error("Patient and date are required");await save("appointments",{patientId:Number($("aPatient").value),date:$("aDate").value,time:$("aTime").value,status:$("aStatus").value,reason:$("aReason").value,createdAt:new Date().toISOString()})});
 await patientsOptions("aPatient");$("aDate").value=today();
 const list=panel("Appointment list","Newest / upcoming");const items=(await getAll("appointments")).sort((a,b)=>(a.date+" "+(a.time||"")).localeCompare(b.date+" "+(b.time||"")));
 const ps=await getAll("patients");const names=new Map(ps.map(p=>[String(p.id),p.name]));
 makeList(list,items.slice().reverse(),"No appointments yet.",a=>cardRow((names.get(String(a.patientId))||"Unknown patient")+" · "+a.date,(a.time||"Time not set")+" · "+a.status+" · "+(a.reason||"No reason"),[btn("Complete","small-btn",async()=>{a.status="completed";await save("appointments",a);await renderAll()}),btn("Delete","small-btn danger-btn",async()=>{if(confirm("Delete this appointment?")){await remove("appointments",a.id);await renderAll()}})]));
 s.append(list)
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
function prescriptionItemRow(){const wrap=node("div","field full");const label=node("label","","Medicine item");const row=node("div");row.style.display="grid";row.style.gridTemplateColumns="repeat(2,minmax(0,1fr))";row.style.gap="8px";["Generic / brand","Strength","Dose","Route","Frequency","Duration","Instructions"].forEach((t,i)=>{const inp=node("input");inp.placeholder=t;inp.dataset.rx=t.toLowerCase().replace(/[^a-z]+/g,"_");inp.style.width="100%";inp.style.minWidth="0";inp.style.padding="10px";inp.style.background="var(--panel2)";inp.style.color="var(--text)";inp.style.border="1px solid var(--line)";inp.style.borderRadius="8px";row.append(inp)});wrap.append(label,row);return wrap}
async function renderPrescriptions(){
 const s=setupSection("prescriptions","Prescriptions","Create, save and print prescriptions. Clinical decisions remain with the treating doctor.");
 const formWrap=node("div");s.append(formWrap);
 const c=panel("Prescription builder","Select patient, add medicines and print");const f=node("form");const g=node("div","clinical-grid");g.append(selectField("Patient *","rxPatient",[]),field("Date","rxDate","date"),field("Diagnosis","rxDiagnosis"),field("Doctor / facility","rxDoctor"),field("Advice / follow-up","rxAdvice","textarea"));f.append(g);
 const itemsBox=node("div");itemsBox.style.marginTop="14px";const itemForms=[];function addItem(){const it=prescriptionItemRow();itemForms.push(it);itemsBox.append(it)}addItem();const add=btn("＋ Add medicine","secondary",addItem);const actions=node("div","form-actions");const saveBtn=node("button","primary","Save prescription");saveBtn.type="submit";actions.append(add,saveBtn);f.append(itemsBox,actions);f.addEventListener("submit",async e=>{e.preventDefault();const patientId=Number($("rxPatient").value);if(!patientId){msg(c,"Select a patient first.");return}const items=itemForms.map(w=>{const o={};w.querySelectorAll("input").forEach(i=>o[i.dataset.rx]=i.value.trim());return o}).filter(o=>Object.values(o).some(Boolean));if(!items.length){msg(c,"Add at least one medicine item.");return}try{await save("prescriptions",{patientId,date:$("rxDate").value||today(),diagnosis:$("rxDiagnosis").value,doctor:$("rxDoctor").value,advice:$("rxAdvice").value,items,createdAt:new Date().toISOString()});await renderAll()}catch(err){msg(c,"Could not save prescription: "+err.message)}});c.append(f);formWrap.append(c);await patientsOptions("rxPatient");$("rxDate").value=today();
 const list=panel("Saved prescriptions","Open to print");const items=(await getAll("prescriptions")).sort((a,b)=>String(b.date).localeCompare(String(a.date)));const ps=await getAll("patients");const names=new Map(ps.map(p=>[String(p.id),p.name]));
 makeList(list,items,"No prescriptions saved yet.",x=>cardRow((names.get(String(x.patientId))||"Unknown patient")+" · "+x.date,(x.diagnosis||"No diagnosis")+" · "+x.items.length+" medicine item(s)",[btn("Print","small-btn",()=>printPrescription(x,names.get(String(x.patientId))||"Patient")) ,btn("Delete","small-btn danger-btn",async()=>{if(confirm("Delete this prescription?")){await remove("prescriptions",x.id);await renderAll()}})]));s.append(list)
}
function printPrescription(rx,patient){const w=window.open("","_blank");if(!w){alert("Allow pop-ups to print the prescription.");return}const escHtml=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));w.document.write("<!doctype html><html><head><title>Prescription</title><meta name='viewport' content='width=device-width'><style>body{font:14px Arial;padding:28px;color:#111}h1{font-size:22px}hr{margin:16px 0}table{width:100%;border-collapse:collapse}td,th{border:1px solid #aaa;padding:8px;text-align:left}small{color:#555}.sign{margin-top:70px;text-align:right}</style></head><body><h1>Medical Prescription</h1><p><b>Patient:</b> "+escHtml(patient)+" &nbsp; <b>Date:</b> "+escHtml(rx.date)+"</p><p><b>Diagnosis:</b> "+escHtml(rx.diagnosis)+"</p><table><tr><th>#</th><th>Medicine</th><th>Strength</th><th>Dose</th><th>Route</th><th>Frequency</th><th>Duration</th><th>Instructions</th></tr>"+rx.items.map((m,i)=>"<tr><td>"+(i+1)+"</td><td>"+escHtml(m.generic_brand)+"</td><td>"+escHtml(m.strength)+"</td><td>"+escHtml(m.dose)+"</td><td>"+escHtml(m.route)+"</td><td>"+escHtml(m.frequency)+"</td><td>"+escHtml(m.duration)+"</td><td>"+escHtml(m.instructions)+"</td></tr>").join("")+"</table><p><b>Advice / follow-up:</b><br>"+escHtml(rx.advice).replace(/\n/g,"<br>")+"</p><div class='sign'>"+escHtml(rx.doctor||"Treating Doctor")+"<br>Signature</div><script>window.onload=()=>window.print()<\/script></body></html>");w.document.close()}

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
async function renderAll(){if(!ready)return;await Promise.all([renderAppointments(),renderPrescriptions(),renderMedicines(),renderInvestigations(),renderReports(),renderFollowups(),updateDashboard()])}
function openProfile(id){if(typeof window.openProfile==="function")window.openProfile(id)}

async function bytesToB64(buffer){const bytes=new Uint8Array(buffer);let out="";for(let i=0;i<bytes.length;i+=0x8000)out+=String.fromCharCode(...bytes.subarray(i,i+0x8000));return btoa(out)}
function b64ToBytes(value){return Uint8Array.from(atob(value),c=>c.charCodeAt(0))}
async function blobToRecord(value){if(value instanceof Blob)return {__blob:true,type:value.type,data:await bytesToB64(await value.arrayBuffer())};return value}
async function recordFromBackup(value){if(value&&value.__blob)return new Blob([b64ToBytes(value.data)],{type:value.type||"application/octet-stream"});return value}
async function deriveBackupKey(pass,salt){const material=await crypto.subtle.importKey("raw",new TextEncoder().encode(pass),"PBKDF2",false,["deriveKey"]);return crypto.subtle.deriveKey({name:"PBKDF2",salt,iterations:310000,hash:"SHA-256"},material,{name:"AES-GCM",length:256},false,["encrypt","decrypt"])}
function downloadFile(name,content){const url=URL.createObjectURL(new Blob([content],{type:"application/json"}));const a=node("a");a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000)}
async function exportEncryptedBackup(pass){
 const names=["patients","visits","clinicalRecords","appointments","prescriptions","medicines","investigations","reports","followups"];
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
 const names=["patients","visits","clinicalRecords","appointments","prescriptions","medicines","investigations","reports","followups"];
 for(const name of names){if(!Array.isArray(payload.stores[name]))throw Error("Backup is missing "+name)}
 const restored={};for(const name of names)restored[name]=await Promise.all(payload.stores[name].map(async x=>{const y={...x};if(y.blob)y.blob=await recordFromBackup(y.blob);return y}));
 if(!confirm("Restore this encrypted backup? Existing patient, visit, clinical and module records on this device will be replaced. This cannot be undone."))return false;
 await new Promise((resolve,reject)=>{const tx=db.transaction(names,"readwrite");names.forEach(name=>{const store=tx.objectStore(name);store.clear();restored[name].forEach(record=>store.put(record))});tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||new Error("Restore aborted"))});
 await renderAll();if(typeof refresh==="function")refresh();return true;
}
function renderBackupSettings(){
 const section=$("settings");if(!section||section.querySelector("#backupPanel"))return;
 const c=panel("Encrypted backup & restore","AES-256-GCM encrypted backup file");
 c.id="backupPanel";
 const p=node("p","subtle","Create a password-encrypted backup of patient, clinical, prescription, appointment, investigation, follow-up and report data. The backup password is not stored. Keep it safe; it cannot be recovered.");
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
  const defs={appointments:[["patientId","patientId"],["date","date"]],prescriptions:[["patientId","patientId"],["date","date"]],medicines:[["generic","generic"],["brand","brand"]],investigations:[["patientId","patientId"],["date","date"]],reports:[["patientId","patientId"],["date","date"]],followups:[["patientId","patientId"],["dueDate","dueDate"]]};
  Object.entries(defs).forEach(([name,indexes])=>{let st;if(!d.objectStoreNames.contains(name))st=d.createObjectStore(name,{keyPath:"id",autoIncrement:true});else st=e.target.transaction.objectStore(name);indexes.forEach(([idx,path])=>{if(!st.indexNames.contains(idx))st.createIndex(idx,path,{unique:false})})});
  let cat;if(!d.objectStoreNames.contains("medicineCatalogue"))cat=d.createObjectStore("medicineCatalogue",{keyPath:"recordKey"});else cat=e.target.transaction.objectStore("medicineCatalogue");
  if(!cat.indexNames.contains("system"))cat.createIndex("system","system",{unique:false});
  if(!cat.indexNames.contains("searchTerms"))cat.createIndex("searchTerms","searchTerms",{unique:false,multiEntry:true});
  if(!d.objectStoreNames.contains("appMeta"))d.createObjectStore("appMeta",{keyPath:"key"});
 };
 req.onsuccess=async()=>{
  db=req.result;db.onversionchange=()=>db.close();ready=true;
  try{renderBackupSettings();await renderAll();if(typeof refresh==="function")refresh()}
  catch(e){console.error("Module initialization error",e);const status=$("status");if(status)status.textContent="Module error"}
 };
 req.onerror=()=>{const status=$("status");if(status)status.textContent="Database error"};
}
window.addEventListener("load",boot);
})();
