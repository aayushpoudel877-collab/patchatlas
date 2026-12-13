"use strict";
const Ledger = (() => {
  const digits = s => String(s).replace(/[०-९]/g, c => String("०१२३४५६७८९".indexOf(c)));
  const key = s => s.normalize("NFKC").trim().replace(/\s+/g," ").toLowerCase();
  function amount(s) {
    const value = digits(s).trim();
    if (!/^(?:\d+|\d{1,3}(?:,\d{2,3})+)(?:\.\d{1,2})?$/.test(value)) throw Error("Enter a rupee amount with up to two decimal places.");
    const [whole, fraction=""] = value.replace(/,/g,"").split(".");
    const minor = Number(whole)*100 + Number(fraction.padEnd(2,"0"));
    if (!Number.isSafeInteger(minor) || minor > 99999999999) throw Error("Amount exceeds the entry limit.");
    return minor;
  }
  const money = n => "रु "+(n/100).toLocaleString("en-IN",{maximumFractionDigits:2});
  function current(events) {
    const latest = new Map();
    for (const e of events) latest.set(e.id,e);
    return [...latest.values()].sort((a,b)=>a.date.localeCompare(b.date)||a.order-b.order);
  }
  const bucket = e => JSON.stringify([key(e.person),e.side]);
  const delta = e => e.kind==="bill" ? e.total-e.paid : -e.paid;
  function validate(events,e) {
    if (!e.person.trim() || e.person.length>100 || e.note.length>500) throw Error("Enter a name up to 100 characters and a note up to 500.");
    if (!["owe","due"].includes(e.side) || !["bill","payment"].includes(e.kind)) throw Error("Choose an account and entry type.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date) || !Number.isFinite(Date.parse(e.date)) || new Date(e.date).toISOString().slice(0,10)!==e.date) throw Error("Choose a valid date.");
    if (![e.total,e.paid].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=99999999999)) throw Error("Invalid amount.");
    if (e.kind==="bill" ? (!e.total || e.paid>e.total) : (!e.paid || e.total!==0)) throw Error("Check the bill total and payment amount.");
    const balances = new Map();
    for (const row of current([...events,e])) {
      const k=bucket(row), balance=(balances.get(k)||0)+delta(row);
      if (balance<0) throw Error("This payment exceeds the balance on that date. Check the person, account and earlier entries.");
      if (!Number.isSafeInteger(balance)) throw Error("Account balance exceeds the supported range.");
      balances.set(k,balance);
    }
  }
  function search(rows,query) {
    let normalized=key(digits(query)).replace(/(\d),(?=\d)/g,"$1").replace(/[?？]/g,"").trim();
    let side;
    if (/\b(?:do i owe|i owe)\b|तिर्न/.test(normalized)) side="owe";
    else if (/\b(?:owe[s]? me|owed to me)\b|लिन बाँकी/.test(normalized)) side="due";
    normalized=normalized.replace(/\b(?:how much|do i owe|i owe|does|owes? me|owed to me)\b/g," ")
      .replace(/(?:लाई|सँग|मा)?\s*कति|कसले|तिर्नु? पर्ने|तिर्न|लिन बाँकी|बाँकी|(?:^|\s)छ$/g," ").trim();
    const terms=normalized.split(/\s+/).filter(Boolean);
    return rows.filter(e=>{
      if(side && e.side!==side) return false;
      const hay=key(digits([e.person,e.note,e.date,e.kind,e.side==="owe"?"I owe तिर्न बाँकी":"owed to me लिन बाँकी",e.total/100,e.paid/100].join(" ")));
      return terms.every(t=>hay.includes(t));
    });
  }
  function suggest(text) {
    const s=digits(text).replace(/,(?!\d)/g," ");
    const num="(?:रु\\.?|Rs\\.?|NPR)?\\s*([0-9][0-9,]*(?:\\.\\d{1,2})?)";
    const take=label=>s.match(new RegExp(label+"\\s*[:=–-]?\\s*"+num,"i"))?.[1] || "";
    return {total:take("(?:grand total|bill total|total|जम्मा|कुल|bill|बिल)"),paid:take("(?:paid|तिरेको|भुक्तानी)")};
  }
  return {amount,current,key,bucket,delta,money,search,validate,suggest};
})();
if(typeof module!=="undefined") module.exports=Ledger;