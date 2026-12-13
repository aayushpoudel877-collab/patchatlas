"use strict";
const $=id=>document.getElementById(id);
const nativeApp=typeof window.HisabAndroid!=="undefined";
const money=Ledger.money;
let db, events=[], editing=null, busy=false;
function node(tag,text,cls){const n=document.createElement(tag);n.textContent=text;if(cls)n.className=cls;return n;}
function localDate(){const d=new Date();return new Date(+d-d.getTimezoneOffset()*60000).toISOString().slice(0,10);}
function matching(){
  const q=$("query").value;
  return Ledger.search(Ledger.current(events),q).reverse();
}
function render(){
  const rows=Ledger.current(events), balances={owe:0,due:0}, names=new Set();
  for(const e of rows){balances[e.side]+=Ledger.delta(e);names.add(e.person);}
  for(const side of ["owe","due"])$(side).textContent=money(balances[side]);
  $("names").replaceChildren(...[...names].map(s=>new Option(s,s)));
  const visible=matching(), groups=new Map();
  for(const e of visible){const k=Ledger.bucket(e);const g=groups.get(k)||{person:e.person,side:e.side,sum:0};groups.set(k,g);}
  for(const e of rows){const account=groups.get(Ledger.bucket(e));if(account)account.sum+=Ledger.delta(e);}
  $("accounts").replaceChildren(...[...groups.values()].map(g=>node("strong",g.person+" · Full balance · "+(g.side==="owe"?"I owe":"Owed to me")+" · "+money(g.sum),"account")));
  const list=$("rows");list.replaceChildren();
  if(!visible.length)list.append(node("p",rows.length?"No matching entries.":"Save your first bill to start your ledger."));
  for(const e of visible){
    const div=node("article","","row");
    div.append(node("b",e.person+" · "+(e.kind==="bill"?"Bill "+money(e.total):"Payment "+money(e.paid))),
      node("p",e.date+" · "+(e.side==="owe"?"I owe":"Owed to me")+(e.kind==="bill"?" · Paid "+money(e.paid):"")+(e.note?" · "+e.note:"")));
    const details=node("details","");details.append(node("summary","Details and history"));
    if(e.image){const img=document.createElement("img");img.alt="Attached bill";img.loading="lazy";img.src=e.image;details.append(img);}
    for(const v of events.filter(v=>v.id===e.id).reverse())details.append(node("p","v"+v.version+" · "+new Date(v.time).toLocaleString()+" · "+v.date+" · "+v.person+" · "+(v.side==="owe"?"I owe":"Owed to me")+" · "+v.kind+" · Bill "+money(v.total)+" · Paid "+money(v.paid)+(v.note?" · "+v.note:"")));
    const edit=node("button","Correct entry","secondary");edit.onclick=()=>{if(busy)return;resetForm();editing=e;for(const id of ["person","side","kind","date","note"])$(id).value=e[id];$("total").value=e.total/100;$("paid").value=e.paid/100;$("formTitle").textContent="Correct entry";$("cancel").hidden=false;estimate();$("person").focus();};details.append(edit);div.append(details);list.append(div);
  }
  $("export").disabled=!visible.length;
}
async function refresh(){const req=db.transaction("events").objectStore("events").getAll();req.onsuccess=()=>{events=req.result;render();};}
function estimate(){
  const bill=$("kind").value==="bill";$("totalLabel").hidden=!bill;
  try{$("estimate").textContent=bill&&$("total").value?"Remaining on bill · "+money(Ledger.amount($("total").value)-Ledger.amount($("paid").value||"0")):"";}catch{$("estimate").textContent="";}
}
function resetForm(){editing=null;$("entry").reset();$("date").value=localDate();$("formTitle").textContent="New entry";$("cancel").hidden=true;$("ocrStatus").textContent="";estimate();}
async function photoData(file){
  if(!file)return editing?.image||"";
  if(file.size>15e6)throw Error("Choose a photo smaller than 15 MB.");
  const url=URL.createObjectURL(file);
  try{const img=new Image();img.src=url;await img.decode();const ratio=Math.min(1,1400/Math.max(img.width,img.height));const c=document.createElement("canvas");c.width=Math.max(1,Math.round(img.width*ratio));c.height=Math.max(1,Math.round(img.height*ratio));c.getContext("2d").drawImage(img,0,0,c.width,c.height);return c.toDataURL("image/jpeg",.78);}finally{URL.revokeObjectURL(url);}
}
function persist(e,version){
  return new Promise((resolve,reject)=>{
    const tx=db.transaction("events","readwrite"),store=tx.objectStore("events"),all=store.getAll();let failure;
    all.onsuccess=()=>{try{
      const rows=all.result,prior=rows.filter(v=>v.id===e.id).at(-1);
      if((prior?.version||0)!==version)throw Error("This entry changed in another window. Reopen it to correct the latest version.");
      e.order=prior?.order??(rows.length+1);e.version=version+1;
      Ledger.validate(rows,e);store.add(e);
    }catch(err){failure=err;tx.abort();}};
    tx.oncomplete=resolve;tx.onabort=()=>reject(failure||tx.error||Error("Could not save. Check device storage."));
  });
}
$("entry").onsubmit=async ev=>{
  ev.preventDefault();if(!db||busy)return;busy=true;$("save").disabled=true;
  try{const prior=editing;const e={id:prior?.id||crypto.randomUUID(),person:$("person").value.trim(),note:$("note").value.trim(),date:$("date").value,kind:$("kind").value,side:$("side").value,time:new Date().toISOString()};
    e.total=e.kind==="bill"?Ledger.amount($("total").value):0;e.paid=Ledger.amount($("paid").value||"0");e.image=await photoData($("photo").files[0]);
    await persist(e,prior?.version||0);resetForm();refresh();$("status").textContent="Entry saved · सुरक्षित भयो";
  }catch(err){$("status").textContent=err.message;}finally{busy=false;$("save").disabled=false;}
};
function applySuggestions(){const s=Ledger.suggest($("sentence").value);const name=$("sentence").value.match(/^([^:\n]{1,100}):\s*(?:total|जम्मा|bill|बिल)/i);if(name&&!$("person").value)$("person").value=name[1].trim();if(s.total)$("total").value=s.total;if(s.paid)$("paid").value=s.paid;estimate();$("ocrStatus").textContent=s.total||s.paid?"Review the suggested amounts before saving.":"No labeled total or payment found. Enter the amounts above.";}
$("suggest").onclick=applySuggestions;
$("ocr").onclick=async()=>{
  const file=$("photo").files[0];if(!file){$("ocrStatus").textContent="Choose a bill photo first.";return;}
  $("ocr").disabled=true;$("save").disabled=true;let worker;
  try{
    $("ocrStatus").textContent="Reading on device… First use downloads the reading tools.";
    if(!window.Tesseract)await new Promise((ok,fail)=>{const s=document.createElement("script");s.src="ocr/tesseract.min.js";s.onload=ok;s.onerror=()=>fail(Error("Reading tools unavailable. Connect once or enter amounts manually."));document.head.append(s);});
    const base=new URL("ocr/",location.href).href;
    worker=await Tesseract.createWorker(["eng","nep"],1,{workerPath:base+"worker.min.js",corePath:base+"tesseract-core-lstm.wasm.js",langPath:base,gzip:false});
    const result=await worker.recognize(await photoData(file));$("sentence").value=result.data.text;applySuggestions();
  }catch(err){$("ocrStatus").textContent="Could not read this photo. You can type amounts and still attach the bill.";}finally{if(worker)await worker.terminate();$("ocr").disabled=false;$("save").disabled=false;}
};
$("export").onclick=()=>{
  const lines=matching().map(e=>[e.date,e.person,e.side==="owe"?"I owe":"Owed to me",e.kind,"Bill "+money(e.total),"Paid "+money(e.paid),e.note].join(" | "));
  const text=["Hisab Kitab statement",...Array.from($("accounts").children,n=>n.textContent),"","Matching transactions",...lines].join("\n");
  if(nativeApp){HisabAndroid.saveStatement(text);return;}
  const url=URL.createObjectURL(new Blob([text],{type:"text/plain;charset=utf-8"}));const a=document.createElement("a");a.href=url;a.download="hisab-statement.txt";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
};
$("cancel").onclick=resetForm;$("query").oninput=render;for(const id of ["total","paid","kind"])$(id).oninput=estimate;
resetForm();$("save").disabled=true;
const open=indexedDB.open("hisab-kitab-local",1);
open.onupgradeneeded=()=>open.result.createObjectStore("events",{keyPath:"sequence",autoIncrement:true});
open.onsuccess=()=>{db=open.result;$("save").disabled=false;refresh();};open.onerror=()=>{$("status").textContent="Local storage unavailable. Allow site storage to save entries.";};
window.addEventListener("focus",()=>{if(db)refresh();});
if(nativeApp)$("android").hidden=true;
else if("serviceWorker" in navigator)navigator.serviceWorker.register("./sw.js").catch(()=>{$("status").textContent="Offline installation is unavailable in this browser.";});