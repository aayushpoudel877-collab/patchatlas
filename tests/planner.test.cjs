const test=require("node:test"), assert=require("node:assert/strict");
const {extract,calendar}=require("../site/dates.js");
test("three formats, leap days and invalid dates",()=>assert.deepEqual(extract("Due 29 Feb 2028. Meet January 2, 2027. Close 2027-11-03. Invalid 31 February 2027.").map(r=>r.date),["2028-02-29","2027-01-02","2027-11-03"]));
test("source evidence and ambiguous dates",()=>{assert.equal(extract("Due 03/04/27.").length,0);assert.equal(extract("Due 12 May 2027.")[0].evidence,"Due 12 May 2027.");});
test("calendar escaping and unicode folding",()=>{const s=calendar([{id:"test",date:"2028-02-29",title:"Form, due",evidence:"नेपाल".repeat(100)}]);assert.ok(s.includes("SUMMARY:Form\\, due"));assert.ok(s.split("\r\n").every(l=>Buffer.byteLength(l)<=75));});