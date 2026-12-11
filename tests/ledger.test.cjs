const test=require("node:test"),assert=require("node:assert/strict");
const L=require("../site/ledger.js");
const bill={id:"1",version:1,order:1,date:"2026-12-12",person:"Maya",side:"owe",kind:"bill",total:245000,paid:150000,note:"Rice",time:"2026-12-12T00:00:00.000Z"};
const payment={...bill,id:"2",order:2,kind:"payment",total:0,paid:50000};
test("Nepali amounts and exact decimals",()=>{assert.equal(L.amount("२,४५०.२५"),245025);assert.throws(()=>L.amount("-1"));assert.throws(()=>L.amount("1.234"));});
test("partial payment leaves 450 and overpayment fails",()=>{L.validate([bill],payment);assert.equal(L.delta(bill)+L.delta(payment),45000);assert.throws(()=>L.validate([bill],{...payment,paid:96000}));});
test("correction replaces previous amount and checks later payments",()=>{const edited={...bill,total:170000};assert.throws(()=>L.validate([bill,payment],edited));assert.equal(L.current([bill,payment,edited]).length,2);});
test("names notes dates and Nepali amounts can be searched",()=>{for(const q of ["maya","rice","2026-12","२४५०"])assert.equal(L.search([bill],q).length,1);});
test("extracts labeled amounts for confirmation",()=>assert.deepEqual(L.suggest("जम्मा रु २,४५० भुक्तानी १,५००"),{total:"2,450",paid:"1,500"}));const correction={...bill,version:2,total:250000};
test("an older version restored after a newer one does not win",()=>assert.equal(L.current([correction,bill])[0].total,250000));
test("backup round trip restores every version and skips duplicates",()=>{
  const file=JSON.parse(JSON.stringify(L.backup([{...bill,sequence:1},{...payment,version:1,sequence:2},{...correction,sequence:3}])));
  assert.equal("sequence" in file.events[0],false);
  const first=L.restore([],file);assert.equal(first.added.length,3);
  const again=L.restore(first.added,file);assert.deepEqual([again.added.length,again.present],[0,3]);
});
test("foreign, damaged, future and unbalanced backups are refused",()=>{
  assert.throws(()=>L.restore([],{events:[]}),/not a Hisab Kitab/);
  assert.throws(()=>L.restore([],{app:"hisab-kitab",format:2,events:[]}),/newer version/);
  assert.throws(()=>L.restore([],{app:"hisab-kitab",format:1,events:[{...bill,image:"javascript:x"}]}),/damaged/);
  assert.throws(()=>L.restore([],{app:"hisab-kitab",format:1,events:[{...payment,version:1}]}),/fails a check/);
});
test("reads unlabeled name and amount lines and skips totals",()=>{
  assert.deepEqual(L.lines("Maya 500\nRam Bahadur 1,200/-\n५०० सीता\nTotal 2,200\n12/12/2026\nCall 9841234567890\nRs. 75.50 Hari Stores"),
    [{name:"Maya",amount:50000},{name:"Ram Bahadur",amount:120000},{name:"सीता",amount:50000},{name:"Hari Stores",amount:7550}]);
});
test("matches misread names to saved people",()=>{
  const names=["Maya","Ram Bahadur","Sita"];
  assert.equal(L.match("Mya",names),"Maya");assert.equal(L.match("ram bahadr",names),"Ram Bahadur");
  assert.equal(L.match("Gopal",names),null);assert.equal(L.match("sita",names),"Sita");
});
test("learns each person's usual account and last bill",()=>{
  const h=L.habits(L.current([bill,{...bill,id:"3",order:3,total:90000},{...bill,id:"4",person:"Ram",side:"due"}]));
  assert.deepEqual(h.get("maya"),{side:"owe",total:90000});assert.equal(h.get("ram").side,"due");
});
test("answers questions with date ranges and exact totals",()=>{
  const old={...payment,id:"5",date:"2026-11-20",paid:20000};
  const rows=L.current([bill,payment,old]);
  const month=L.ask(rows,"payments this month","2026-12-12");
  assert.deepEqual([month.rows.length,month.paid,month.range[0]],[1,50000,"2026-12-01"]);
  assert.equal(L.ask(rows,"maya last month","2026-12-12").rows.length,1);
  assert.deepEqual(L.ask(rows,"last month","2026-03-05").range,["2026-02-01","2026-02-28"]);
  const all=L.ask(rows,"how much does Maya","2026-12-12");assert.deepEqual([all.rows.length,all.bills,all.paid],[3,245000,220000]);
});
test("enrols people once and restores them from backups",()=>{
  const ram={name:" Ram ",side:"due"};const [p]=L.enrol([],[ram]);
  assert.deepEqual(p,{key:L.bucket({person:"Ram",side:"due"}),name:"Ram",side:"due"});
  assert.equal(L.enrol([p],[{name:"ram",side:"due"}]).length,0);
  assert.equal(L.restore([],L.backup([],[ram]),[]).people.length,1);
  assert.throws(()=>L.restore([],{app:"hisab-kitab",format:1,events:[],people:[{name:""}]}),/damaged/);
});
