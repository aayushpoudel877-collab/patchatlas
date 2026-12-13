const test=require("node:test"),assert=require("node:assert/strict");
const L=require("../site/ledger.js");
const bill={id:"1",version:1,order:1,date:"2026-12-12",person:"Maya",side:"owe",kind:"bill",total:245000,paid:150000,note:"Rice"};
const payment={...bill,id:"2",order:2,kind:"payment",total:0,paid:50000};
test("Nepali amounts and exact decimals",()=>{assert.equal(L.amount("२,४५०.२५"),245025);assert.throws(()=>L.amount("-1"));assert.throws(()=>L.amount("1.234"));});
test("partial payment leaves 450 and overpayment fails",()=>{L.validate([bill],payment);assert.equal(L.delta(bill)+L.delta(payment),45000);assert.throws(()=>L.validate([bill],{...payment,paid:96000}));});
test("correction replaces previous amount and checks later payments",()=>{const edited={...bill,total:170000};assert.throws(()=>L.validate([bill,payment],edited));assert.equal(L.current([bill,payment,edited]).length,2);});
test("names notes dates and Nepali amounts can be searched",()=>{for(const q of ["maya","rice","2026-12","२४५०"])assert.equal(L.search([bill],q).length,1);});
test("extracts labeled amounts for confirmation",()=>assert.deepEqual(L.suggest("जम्मा रु २,४५० भुक्तानी १,५००"),{total:"2,450",paid:"1,500"}));
test("questions filter the correct side and grouped amounts",()=>{
  const rows=[bill,{...bill,side:"due"}];
  assert.equal(L.search(rows,"How much do I owe Maya?")[0].side,"owe");
  assert.equal(L.search(rows,"How much does Maya owe me?")[0].side,"due");
  assert.equal(L.search(rows,"Maya लाई कति तिर्न बाँकी छ?").length,1);
  assert.equal(L.search(rows,"२,४५०").length,2);
});
test("sentence punctuation is separated from money",()=>assert.equal(L.suggest("Maya: total 2450, paid 1500").total,"2450"));