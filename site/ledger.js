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
    for (const e of events) if (!latest.has(e.id) || e.version >= latest.get(e.id).version) latest.set(e.id,e);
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
    const normalized=key(digits(query));
    const terms=normalized.split(/\s+/).filter(Boolean);
    return rows.filter(e=>{
      const hay=key(digits([e.person,e.note,e.date,e.kind,e.side==="owe"?"I owe तिर्न बाँकी":"owed to me लिन बाँकी",e.total/100,e.paid/100].join(" ")));
      return terms.every(t=>hay.includes(t));
    });
  }
  function suggest(text) {
    const s=digits(text);
    const num="(?:रु\\.?|Rs\\.?|NPR)?\\s*([0-9][0-9,]*(?:\\.\\d{1,2})?)";
    const take=label=>s.match(new RegExp(label+"\\s*[:=–-]?\\s*"+num,"i"))?.[1] || "";
    return {total:take("(?:grand total|bill total|total|जम्मा|कुल)"),paid:take("(?:paid|तिरेको|भुक्तानी)")};
  }
  const backup = (events,people=[],now=new Date()) => ({app:"hisab-kitab",format:1,created:now.toISOString(),events:events.map(({sequence,...e})=>e),people});
  // People enrolled before their first entry; returns the ones not already known.
  function enrol(known,list) {
    const keys=new Set(known.map(p=>p.key)), out=[];
    for (const p of list) {
      if (!p || typeof p.name!=="string" || !p.name.trim() || p.name.length>100 || !["owe","due"].includes(p.side)) throw Error("Enter a name up to 100 characters and choose an account.");
      const person={key:bucket({person:p.name,side:p.side}),name:p.name.trim(),side:p.side};
      if (!keys.has(person.key)) { keys.add(person.key); out.push(person); }
    }
    return out;
  }
  function restore(existing,data,people=[]) {
    if (data?.app!=="hisab-kitab" || !Array.isArray(data.events)) throw Error("This file is not a Hisab Kitab backup.");
    if (data.format!==1) throw Error("This backup needs a newer version of Hisab Kitab. Update the app and try again.");
    const seen=new Set(existing.map(e=>e.id+"#"+e.version)), rows=[...existing], added=[];
    for (const raw of data.events) {
      if (!raw || typeof raw!=="object") throw Error("The backup is damaged.");
      const {sequence,...e}=raw;
      const ok=typeof e.id==="string" && e.id && e.id.length<=100 && Number.isSafeInteger(e.version) && e.version>0 && Number.isFinite(e.order) && typeof e.time==="string"
        && ["person","note","date","side","kind"].every(k=>typeof e[k]==="string") && (e.image===undefined || e.image==="" || typeof e.image==="string" && e.image.startsWith("data:image/"));
      if (!ok) throw Error("The backup is damaged.");
      if (seen.has(e.id+"#"+e.version)) continue;
      seen.add(e.id+"#"+e.version);
      try { validate(rows,e); } catch (err) { throw Error("Backup not restored: entry for "+e.person+" on "+e.date+" fails a check. "+err.message); }
      rows.push(e); added.push(e);
    }
    let newPeople;
    try { newPeople=enrol(people,data.people===undefined?[]:Array.isArray(data.people)?data.people:[null]); } catch { throw Error("The backup is damaged."); }
    return {added,present:data.events.length-added.length,people:newPeople};
  }
  // Unlabeled lists: one "name amount" pair per line, e.g. "Maya 500" or "५०० सीता".
  function lines(text) {
    const out=[];
    for (const raw of digits(text).split(/\r?\n/)) {
      const line=raw.replace(/\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}/g," ").replace(/\/-/g," ");
      if (/\b(?:grand total|sub ?total|total|paid|balance|date|change)\b|जम्मा|कुल|तिरेको|भुक्तानी|मिति|बाँकी/i.test(line)) continue;
      const nums=line.match(/\d[\d,]*(?:\.\d+)?/g);
      if (!nums) continue;
      let value; try { value=amount(nums.at(-1)); } catch { continue; }
      if (!value) continue;
      const name=line.replace(/\d[\d,]*(?:\.\d+)?/g," ").replace(/रु\.?|\brs\b\.?|\bnpr\b/gi," ").replace(/[^\p{L}\p{M}\s&']/gu," ").replace(/\s+/g," ").trim();
      if (/\p{L}/u.test(name) && name.length<=100) out.push({name,amount:value});
    }
    return out;
  }
  function similarity(a,b) {
    a=key(a); b=key(b);
    if (a===b) return 1;
    let prev=Array.from({length:b.length+1},(_,i)=>i);
    for (let i=1;i<=a.length;i++) {
      const row=[i];
      for (let j=1;j<=b.length;j++) row[j]=Math.min(prev[j]+1,row[j-1]+1,prev[j-1]+(a[i-1]===b[j-1]?0:1));
      prev=row;
    }
    return 1-prev[b.length]/Math.max(a.length,b.length,1);
  }
  // Best saved name for a misread one, or null when nothing is close enough.
  function match(name,names) {
    let best=null,score=0.75;
    for (const n of names) { const s=similarity(name,n); if (s>=score && (s>score || !best)) { best=n; score=s; } }
    return best;
  }
  // What each person usually is: most-used account and last bill total, learned from current entries.
  function habits(rows) {
    const seen=new Map();
    for (const e of rows) {
      const h=seen.get(key(e.person))||{owe:0,due:0,total:0};
      h[e.side]++; if (e.kind==="bill") h.total=e.total;
      seen.set(key(e.person),h);
    }
    return new Map([...seen].map(([k,h])=>[k,{side:h.due>h.owe?"due":"owe",total:h.total}]));
  }
  // Questions: time phrases become a date range, the rest is searched; totals are summed exactly.
  function ask(rows,question,today) {
    const shift=(d,days)=>new Date(Date.parse(d)+days*864e5).toISOString().slice(0,10);
    const ym=(y,m)=>{const d=new Date(Date.UTC(y,m,1));return d.toISOString().slice(0,7);};
    const y=+today.slice(0,4), m=+today.slice(5,7)-1, last=ym(y,m-1);
    const ranges=[
      [/\byesterday\b|हिजो/gi,[shift(today,-1),shift(today,-1)]],
      [/\btoday\b|आज/gi,[today,today]],
      [/\blast month\b|गत महिना|अघिल्लो महिना/gi,[last+"-01",shift(today.slice(0,8)+"01",-1)]],
      [/\bthis month\b|यो महिना|यस महिना/gi,[today.slice(0,8)+"01",today]],
      [/\bthis year\b|यो वर्ष|यस वर्ष|यो साल/gi,[today.slice(0,5)+"01-01",today]],
    ];
    let q=question, range=null;
    for (const [re,r] of ranges) if (re.test(q)) { range=r; q=q.replace(re," "); }
    q=q.replace(/लाई|सँग|कति|कसले|पैसा|छ\?/g," ")
      .replace(/\b(?:how much|how many|what|show|did|do i|does|is|are|the|all|in|for|from|entries|to me|owe me)\b/gi," ")
      .replace(/\b(?:payments?|paid)\b|भुक्तानी|तिरेको/gi," payment ").replace(/\bbills\b|बिल/gi," bill ").replace(/[?？]/g," ");
    const inRange=range?rows.filter(e=>e.date>=range[0]&&e.date<=range[1]):rows;
    const found=search(inRange,q);
    return {rows:found,range,bills:found.reduce((n,e)=>n+(e.kind==="bill"?e.total:0),0),paid:found.reduce((n,e)=>n+e.paid,0)};
  }
  return {amount,backup,restore,enrol,lines,match,habits,ask,current,key,bucket,delta,money,search,validate,suggest};
})();
if(typeof module!=="undefined") module.exports=Ledger;