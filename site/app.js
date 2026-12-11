"use strict";
const el = id => document.getElementById(id);
let entries = [];
function selected() {return entries.filter(e=>e.box.checked);}
function sync() {el("save").disabled = selected().length === 0;}
function field(parent, label, type, value) {
  const wrapper = document.createElement("label"); wrapper.append(label);
  const input = document.createElement("input"); input.type=type; input.value=value;
  wrapper.append(input); parent.append(wrapper); return input;
}
function reset() {entries=[];el("items").replaceChildren();sync();}
function read() {
  reset();
  const rows = NoticeDates.extract(el("source").value);
  el("status").textContent = rows.length ? rows.length+" dated entries found. Select the ones you want and check each date against its source." :
    "No supported dates found. Check for a complete date with an English month and year, or YYYY-MM-DD.";
  for (const row of rows) {
    const card=document.createElement("fieldset");
    const box=field(card,"Include in calendar","checkbox",""); box.addEventListener("change",sync);
    const title=field(card,"Calendar title","text",row.title);
    const date=field(card,"Date","date",row.date);
    const quote=document.createElement("blockquote");quote.textContent=row.evidence;card.append(quote);
    el("items").append(card); entries.push({box,title,date,id:crypto.randomUUID(),evidence:row.evidence});
  }
}
el("source").addEventListener("input",()=>{reset();el("status").textContent="Choose Find dates to review this notice.";});
el("read").addEventListener("click",read);
el("demo").addEventListener("click",()=>{el("source").value="Spring term notice\nSubmit the scholarship form by 18 January 2027.\nBring the signed consent form on January 22, 2027.\nParent orientation takes place on 2027-01-25.";read();});
el("save").addEventListener("click",()=>{
  try {
    const rows=selected().map(e=>({id:e.id,title:e.title.value,date:e.date.value,evidence:e.evidence}));
    const url=URL.createObjectURL(new Blob([NoticeDates.calendar(rows)],{type:"text/calendar;charset=utf-8"}));
    const a=document.createElement("a");a.href=url;a.download="noticebook.ics";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    el("status").textContent="Calendar exported. Open the .ics file in your calendar app.";
  } catch(error) {el("status").textContent=error.message;}
});