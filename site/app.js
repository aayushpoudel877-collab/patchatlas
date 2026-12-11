"use strict";
const $=id=>document.getElementById(id);
const nativeApp=typeof window.HisabAndroid!=="undefined";
const money=Ledger.money, sideLabel=s=>s==="owe"?"I owe":"Owed to me";
let db, events=[], people=[], habits=new Map(), found=[], editing=null, busy=false;
function node(tag,text,cls){const n=document.createElement(tag);n.textContent=text;if(cls)n.className=cls;return n;}
function field(label,value,mode){const n=document.createElement("input");n.value=value;n.setAttribute("aria-label",label);if(mode)n.inputMode=mode;return n;}
function button(text,onclick){const b=node("button",text,"btn btn--secondary");b.type="button";b.onclick=onclick;return b;}
function localDate(){const d=new Date();return new Date(+d-d.getTimezoneOffset()*60000).toISOString().slice(0,10);}
const matching=()=>Ledger.ask(Ledger.current(events),$("query").value,localDate());

function render(){
  const rows=Ledger.current(events), balances={owe:0,due:0}, groups=new Map();
  for(const p of people)groups.set(p.key,{person:p.name,side:p.side,sum:0});
  for(const e of rows){balances[e.side]+=Ledger.delta(e);const k=Ledger.bucket(e);const g=groups.get(k)||{person:e.person,side:e.side,sum:0};g.sum+=Ledger.delta(e);groups.set(k,g);}
  habits=Ledger.habits(rows);
  for(const side of ["owe","due"])$(side).textContent=money(balances[side]);
  $("names").replaceChildren(...[...new Set([...groups.values()].map(g=>g.person))].map(s=>new Option(s,s)));
  renderQuick([...groups.values()]);
  const answer=matching(), visible=answer.rows.slice().reverse(), shown=new Map();
  $("answer").textContent=$("query").value.trim()?visible.length+(visible.length===1?" entry":" entries")+" · Bills "+money(answer.bills)+" · Paid "+money(answer.paid)+(answer.range?" · "+answer.range[0]+" to "+answer.range[1]:""):"";
  for(const e of visible){const k=Ledger.bucket(e);const g=shown.get(k)||{person:e.person,side:e.side,sum:0};g.sum+=Ledger.delta(e);shown.set(k,g);}
  $("accounts").replaceChildren(...[...shown.values()].map(g=>node("strong",g.person+" · "+sideLabel(g.side)+" · "+money(g.sum),"account")));
  const list=$("rows");list.replaceChildren();
  if(!visible.length)list.append(node("p",rows.length?"No matching entries.":"Save your first bill to start your ledger.","muted"));
  for(const e of visible){
    const div=node("article","","row");
    div.append(node("b",e.person+" · "+(e.kind==="bill"?"Bill "+money(e.total):"Payment "+money(e.paid))),
      node("p",e.date+" · "+sideLabel(e.side)+(e.kind==="bill"?" · Paid "+money(e.paid):"")+(e.note?" · "+e.note:"")));
    const details=node("details","");details.append(node("summary","Details and history"));
    if(e.image){const img=document.createElement("img");img.alt="Attached bill for "+e.person;img.loading="lazy";img.src=e.image;details.append(img);}
    for(const v of events.filter(v=>v.id===e.id).sort((a,b)=>b.version-a.version))details.append(node("p","v"+v.version+" · "+new Date(v.time).toLocaleString()+" · "+v.date+" · "+v.person+" · "+sideLabel(v.side)+" · "+v.kind+" · Bill "+money(v.total)+" · Paid "+money(v.paid)+(v.note?" · "+v.note:"")));
    details.append(button("Correct entry",()=>{if(busy)return;resetForm();editing=e;for(const id of ["person","side","kind","date","note"])$(id).value=e[id];$("total").value=e.total/100;$("paid").value=e.paid/100;$("formTitle").textContent="Correct entry";$("cancel").hidden=false;estimate();$("person").focus();}));
    div.append(details);list.append(div);
  }
  $("export").disabled=!visible.length;$("backup").disabled=!events.length&&!people.length;
}
function renderQuick(groups){
  if(!groups.length){$("quick").replaceChildren(node("p","Add a person above, or save an entry, to fill this list.","muted"));return;}
  $("quick").replaceChildren(...groups.sort((a,b)=>a.person.localeCompare(b.person)).map(g=>{
    const row=node("div","","quick"), head=node("p","","quick__head"), amount=field("Amount for "+g.person+", "+sideLabel(g.side),"","decimal");
    amount.placeholder="Amount (रु)";
    head.append(node("b",g.person),node("span",sideLabel(g.side),"muted"),node("span",money(g.sum),"quick__sum"));
    row.append(head,amount,button("Add bill",()=>quickAdd(g,"bill",amount)),button(g.side==="due"?"Got paid":"I paid",()=>quickAdd(g,"payment",amount)));
    return row;
  }));
}
function refresh(){const tx=db.transaction(["events","people"]),a=tx.objectStore("events").getAll(),b=tx.objectStore("people").getAll();tx.oncomplete=()=>{events=a.result;people=b.result;render();};}
// One readwrite transaction: build(events, people) returns {added, people} to store, or throws and nothing is saved.
function write(build){
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(["events","people"],"readwrite"),ev=tx.objectStore("events"),pp=tx.objectStore("people"),a=ev.getAll();let failure,out;
    a.onsuccess=()=>{const b=pp.getAll();b.onsuccess=()=>{try{out=build(a.result,b.result);for(const e of out.added||[])ev.add(e);for(const p of out.people||[])pp.add(p);}catch(err){failure=err;tx.abort();}};};
    tx.oncomplete=()=>resolve(out);tx.onabort=()=>reject(failure||tx.error||Error("Could not save. Check device storage."));
  });
}
function addEntries(list){
  return write(rows=>{const all=[...rows];for(const x of list){const e={id:crypto.randomUUID(),image:"",time:new Date().toISOString(),...x,version:1,order:all.length+1};Ledger.validate(all,e);all.push(e);}return {added:all.slice(rows.length)};}).then(refresh);
}
function persist(e,version){
  return write(rows=>{
    const prior=rows.filter(v=>v.id===e.id).sort((a,b)=>a.version-b.version).at(-1);
    if((prior?.version||0)!==version)throw Error("This entry changed in another window. Reopen it to correct the latest version.");
    e.order=prior?.order??(rows.length+1);e.version=version+1;Ledger.validate(rows,e);return {added:[e]};
  });
}
async function quickAdd(g,kind,input){
  if(!db||busy)return;busy=true;
  try{const value=Ledger.amount(input.value);if(!value)throw Error("Enter an amount above zero.");
    await addEntries([{person:g.person,side:g.side,kind,date:localDate(),note:"",total:kind==="bill"?value:0,paid:kind==="bill"?0:value}]);
    $("quickStatus").textContent=(kind==="bill"?"Bill":"Payment")+" of "+money(value)+" saved for "+g.person;
  }catch(err){$("quickStatus").textContent=err.message;}finally{busy=false;}
}
$("enrol").onsubmit=async ev=>{
  ev.preventDefault();if(!db||busy)return;busy=true;
  try{const name=$("enrolName").value,side=$("enrolSide").value;
    const r=await write((rows,known)=>Ledger.current(rows).some(e=>Ledger.bucket(e)===Ledger.bucket({person:name,side}))?{people:[]}:{people:Ledger.enrol(known,[{name,side}])});
    $("quickStatus").textContent=name.trim()+(r.people.length?" added to the list.":" is already in the list.");$("enrolName").value="";refresh();
  }catch(err){$("quickStatus").textContent=err.message;}finally{busy=false;}
};
function estimate(){
  const bill=$("kind").value==="bill";$("totalLabel").hidden=!bill;
  try{$("estimate").textContent=bill&&$("total").value?"Remaining on bill · "+money(Ledger.amount($("total").value)-Ledger.amount($("paid").value||"0")):"";}catch{$("estimate").textContent="";}
}
function resetForm(){editing=null;$("entry").reset();$("date").value=localDate();$("total").placeholder="2,450";$("formTitle").textContent="New entry";$("cancel").hidden=true;$("ocrStatus").textContent="";found=[];showFound();estimate();}
async function photoData(file){
  if(!file)return editing?.image||"";
  if(file.size>15e6)throw Error("Choose a photo smaller than 15 MB.");
  const url=URL.createObjectURL(file);
  try{const img=new Image();img.src=url;await img.decode();const ratio=Math.min(1,1400/Math.max(img.width,img.height));const c=document.createElement("canvas");c.width=Math.max(1,Math.round(img.width*ratio));c.height=Math.max(1,Math.round(img.height*ratio));c.getContext("2d").drawImage(img,0,0,c.width,c.height);return c.toDataURL("image/jpeg",.78);}finally{URL.revokeObjectURL(url);}
}
// Grey and stretch the contrast so faint pencil and thermal-paper text reads better.
async function forReading(src){
  const img=new Image();img.src=src;await img.decode();
  const c=document.createElement("canvas");c.width=img.width;c.height=img.height;const g=c.getContext("2d");g.drawImage(img,0,0);
  const d=g.getImageData(0,0,c.width,c.height),p=d.data;let lo=255,hi=0;
  for(let i=0;i<p.length;i+=4){const y=(p[i]*299+p[i+1]*587+p[i+2]*114)/1000;p[i]=y;if(y<lo)lo=y;if(y>hi)hi=y;}
  const k=255/Math.max(1,hi-lo);for(let i=0;i<p.length;i+=4)p[i]=p[i+1]=p[i+2]=(p[i]-lo)*k;
  g.putImageData(d,0,0);return c.toDataURL("image/png");
}
$("entry").onsubmit=async ev=>{
  ev.preventDefault();if(!db||busy)return;busy=true;$("save").disabled=true;
  try{const prior=editing;const e={id:prior?.id||crypto.randomUUID(),person:$("person").value.trim(),note:$("note").value.trim(),date:$("date").value,kind:$("kind").value,side:$("side").value,time:new Date().toISOString()};
    e.total=e.kind==="bill"?Ledger.amount($("total").value):0;e.paid=Ledger.amount($("paid").value||"0");e.image=await photoData($("photo").files[0]);
    await persist(e,prior?.version||0);resetForm();refresh();$("status").textContent="Entry saved · सुरक्षित भयो";
  }catch(err){$("status").textContent=err.message;}finally{busy=false;$("save").disabled=false;}
};
$("person").onchange=()=>{if(editing)return;const h=habits.get(Ledger.key($("person").value));if(!h)return;$("side").value=h.side;if(h.total)$("total").placeholder=String(h.total/100);};
function applySuggestions(){const s=Ledger.suggest($("sentence").value);if(s.total)$("total").value=s.total;if(s.paid)$("paid").value=s.paid;estimate();$("ocrStatus").textContent=s.total||s.paid?"Review the suggested amounts before saving.":"No labeled total or payment found. Enter the amounts above.";return s.total||s.paid;}
function findList(){
  const names=[...new Set(Ledger.current(events).map(e=>e.person).concat(people.map(p=>p.name)))];
  found=Ledger.lines($("sentence").value).map(r=>{const m=Ledger.match(r.name,names);return {name:m||r.name,from:m&&m!==r.name?r.name:"",text:String(r.amount/100),on:true};});
  showFound();return found.length;
}
function showFound(){
  const box=$("found");box.hidden=!found.length;
  if(!found.length){box.replaceChildren();return;}
  const kids=[node("h3","Found "+found.length+" names with amounts"),node("p","Account, entry type and date come from the form above.","muted")];
  found.forEach((r,i)=>{
    const row=node("div","","found"), tick=document.createElement("input"), name=field("Name, row "+(i+1),r.name), amount=field("Amount, row "+(i+1),r.text,"decimal");
    tick.type="checkbox";tick.checked=r.on;tick.setAttribute("aria-label","Save row "+(i+1));tick.onchange=()=>{r.on=tick.checked;};
    name.maxLength=100;name.oninput=()=>{r.name=name.value;};amount.oninput=()=>{r.text=amount.value;};
    row.append(tick,name,amount);if(r.from)row.append(node("small","Matched from “"+r.from+"”","chip"));
    kids.push(row);
  });
  kids.push(button("Save ticked entries",saveFound));box.replaceChildren(...kids);
}
async function saveFound(){
  if(!db||busy)return;busy=true;
  try{const kind=$("kind").value,side=$("side").value,date=$("date").value;
    const list=found.filter(r=>r.on).map(r=>{const value=Ledger.amount(r.text);return {person:r.name.trim(),side,kind,date,note:"",total:kind==="bill"?value:0,paid:kind==="bill"?0:value};});
    if(!list.length)throw Error("Tick at least one row to save.");
    await addEntries(list);found=[];showFound();$("ocrStatus").textContent="Saved "+list.length+" entries · सुरक्षित भयो";
  }catch(err){$("ocrStatus").textContent=err.message;}finally{busy=false;}
}
function readText(){const labeled=applySuggestions(),n=findList();if(n>1||n&&!labeled)$("ocrStatus").textContent="Found "+n+" names with amounts. Check them below, then save.";else if(!labeled)$("ocrStatus").textContent="No names with amounts or labeled totals found. Enter the amounts above.";}
$("suggest").onclick=readText;
$("ocr").onclick=async()=>{
  const file=$("photo").files[0];if(!file){$("ocrStatus").textContent="Choose a bill or list photo first.";return;}
  $("ocr").disabled=true;$("save").disabled=true;let worker;
  try{
    $("ocrStatus").textContent="Reading on device… First use downloads the reading tools.";
    if(!window.Tesseract)await new Promise((ok,fail)=>{const s=document.createElement("script");s.src="ocr/tesseract.min.js";s.onload=ok;s.onerror=()=>fail(Error("Reading tools unavailable."));document.head.append(s);});
    const base=new URL("ocr/",location.href).href;
    worker=await Tesseract.createWorker(["eng","nep"],1,{workerPath:base+"worker.min.js",corePath:base+"tesseract-core-lstm.wasm.js",langPath:base,gzip:false});
    const result=await worker.recognize(await forReading(await photoData(file)));$("sentence").value=result.data.text;readText();
  }catch(err){$("ocrStatus").textContent="Could not read this photo. Connect once to get the reading tools, or type the amounts.";}finally{if(worker)await worker.terminate();$("ocr").disabled=false;$("save").disabled=false;}
};
function saveFile(name,text,type){
  if(nativeApp){HisabAndroid.saveFile(name,text);return;}
  const url=URL.createObjectURL(new Blob([text],{type:type+";charset=utf-8"}));const a=document.createElement("a");a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
$("export").onclick=()=>{
  const lines=matching().rows.slice().reverse().map(e=>[e.date,e.person,sideLabel(e.side),e.kind,"Bill "+money(e.total),"Paid "+money(e.paid),e.note].join(" | "));
  saveFile("hisab-statement.txt",["Hisab Kitab statement",...Array.from($("accounts").children,n=>n.textContent),"",...lines].join("\n"),"text/plain");
};
$("backup").onclick=()=>saveFile("hisab-backup-"+localDate()+".json",JSON.stringify(Ledger.backup(events,people.map(({name,side})=>({name,side})))),"application/json");
$("restore").onclick=()=>$("restoreFile").click();
$("restoreFile").onchange=async()=>{
  const file=$("restoreFile").files[0];$("restoreFile").value="";if(!file||!db||busy)return;busy=true;$("save").disabled=true;
  try{
    let data;try{data=JSON.parse(await file.text());}catch{throw Error("This file is not a Hisab Kitab backup.");}
    const r=await write((rows,known)=>Ledger.restore(rows,data,known));
    resetForm();refresh();$("backupStatus").textContent="Backup restored · "+r.added.length+" added, "+r.present+" already present"+(r.people.length?", "+r.people.length+" people added":"");
  }catch(err){$("backupStatus").textContent=err.message;}finally{busy=false;$("save").disabled=false;}
};
$("cancel").onclick=resetForm;$("query").oninput=render;for(const id of ["total","paid","kind"])$(id).oninput=estimate;
resetForm();$("save").disabled=true;
const open=indexedDB.open("hisab-kitab-local",2);
open.onupgradeneeded=()=>{const d=open.result;if(!d.objectStoreNames.contains("events"))d.createObjectStore("events",{keyPath:"sequence",autoIncrement:true});if(!d.objectStoreNames.contains("people"))d.createObjectStore("people",{keyPath:"key"});};
open.onsuccess=()=>{db=open.result;$("save").disabled=false;refresh();};open.onerror=()=>{$("status").textContent="Local storage unavailable. Allow site storage to save entries.";};
window.addEventListener("focus",()=>{if(db&&!document.activeElement?.closest?.(".quick,.found"))refresh();});
if(nativeApp)$("android").hidden=true;
else if("serviceWorker" in navigator)navigator.serviceWorker.register("./sw.js").catch(()=>{$("status").textContent="Offline installation is unavailable in this browser.";});
