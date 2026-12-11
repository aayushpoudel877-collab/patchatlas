"use strict";
const NoticeDates = (() => {
  const months = "January February March April May June July August September October November December".split(" ");
  const names = months.map(m => m.slice(0,3) + "(?:" + m.slice(3) + ")?").join("|");
  const pattern = new RegExp("\\b(?:((?:19|20)\\d{2})-(\\d{2})-(\\d{2})|(\\d{1,2})\\s+("+names+")\\s+((?:19|20)\\d{2})|("+names+")\\s+(\\d{1,2}),?\\s+((?:19|20)\\d{2}))\\b","gi");
  function valid(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const d = new Date(value+"T00:00:00Z");
    return Number.isFinite(+d) && d.toISOString().slice(0,10) === value;
  }
  function extract(text) {
    const rows = [];
    for (const sentence of text.match(/[^.!?\n।]+(?:[.!?।]|$)?/gu) || []) {
      const evidence = sentence.trim();
      for (const m of evidence.matchAll(pattern)) {
        const month = m[2] || months.findIndex(name => name.toLowerCase().startsWith((m[5] || m[7]).toLowerCase()))+1;
        const date = [m[1] || m[6] || m[9], String(month).padStart(2,"0"), (m[3] || m[4] || m[8]).padStart(2,"0")].join("-");
        if (valid(date)) rows.push({date, evidence, title:evidence.slice(0,180)});
      }
    }
    return rows;
  }
  function escapeText(s) { return s.replace(/\\/g,"\\\\").replace(/\r\n|\r|\n/g,"\\n").replace(/,/g,"\\,").replace(/;/g,"\\;"); }
  function fold(line) {
    const encoder = new TextEncoder(); let size = 0, output = "";
    for (const char of line) {
      const bytes = encoder.encode(char).length;
      if (size + bytes > 75) {output += "\r\n "; size = 1;}
      size += bytes; output += char;
    }
    return output;
  }
  function calendar(rows) {
    const lines = ["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//Noticebook//Planner//EN","CALSCALE:GREGORIAN"];
    const stamp = new Date().toISOString().replace(/[-:]/g,"").replace(/\.\d{3}/,"");
    for (const row of rows) {
      if (!valid(row.date) || !row.title.trim()) throw Error("Enter a valid date and a title for each selected entry.");
      lines.push("BEGIN:VEVENT","UID:"+row.id+"@noticebook","DTSTAMP:"+stamp,"DTSTART;VALUE=DATE:"+row.date.replace(/-/g,""),
        "SUMMARY:"+escapeText(row.title),"DESCRIPTION:"+escapeText(row.evidence),"END:VEVENT");
    }
    return [...lines,"END:VCALENDAR"].map(fold).join("\r\n")+"\r\n";
  }
  return {extract,calendar};
})();
if(typeof module !== "undefined") module.exports = NoticeDates;