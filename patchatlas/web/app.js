"use strict";
const $ = id => document.getElementById(id);
const demo = {
  "src/client.py": "import requests\nimport random\n\nresponse = requests.get('https://example.invalid', verify=False)\nreset_token = random.randint(100000, 999999)\n",
  "tests/test_digest.py": "from hashlib import md5\n\nfixture_checksum = md5(b'demo')\n",
};
let uploaded = Object.create(null);
let last = null;
let selected = null;
let pollGeneration = 0;
let historyGeneration = 0;
const scansUrl = "/api/v1/scans";

function element(tag, text, className) {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

function render() {
  $("count").textContent = last.scanned;
  $("total").textContent = last.findings.length;
  $("gate").textContent = last.gate[0].toUpperCase() + last.gate.slice(1);
  $("gate").dataset.state = last.gate;
  const list = $("results");
  list.replaceChildren();
  for (const issue of last.diagnostics) {
    list.append(element("p", issue.path + ": " + issue.message, "empty"));
  }
  const severity = $("severity").value.toLowerCase();
  const findings = last.findings.filter(row => !severity || row.severity === severity);
  if (!findings.length) {
    list.append(element("p", "No findings match this review view.", "empty"));
  }
  for (const row of findings) {
    const card = element("article", "", "card");
    const heading = element("div", "", "section-title");
    heading.append(element("h3", row.title), element("span", row.severity.toUpperCase(), "badge " + row.severity));
    card.append(heading, element("div", row.path + ":" + row.line + " · " + row.rule + " · " + row.cwe, "meta"),
                element("p", row.fix), element("div",
                  "Priority " + row.score.toFixed(2) + " · Logistic " + row.logistic.toFixed(2) +
                  " · Neural " + row.neural.toFixed(2), "meta"));
    for (const reason of row.violations) card.append(element("div", reason, "gate-detail"));
    const sources = element("details", "");
    const links = element("ul", "");
    for (const source of row.sources) {
      const li = element("li", "");
      const link = element("a", source.title);
      link.href = source.url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      li.append(link, element("p", source.text));
      links.append(li);
    }
    sources.append(element("summary", "Remediation sources"), links);
    card.append(sources);
    list.append(card);
  }
}

function markStale() {
  if (last) $("feedback").textContent = "Inputs changed. Run a new review to update the findings.";
  $("export").disabled = true;
}

async function request(path, options) {
  const response = await fetch(path, options);
  const data = await response.json();
  if (!response.ok) throw Error(data.error || "The request failed.");
  return data;
}

async function refreshHistory() {
  const generation = ++historyGeneration;
  const history = $("history-list");
  try {
    const {scans} = await request(scansUrl);
    if (generation !== historyGeneration) return;
    const items = scans.map(job => {
      const item = element("button", "", "secondary history-item");
      const title = element("span", "Scan " + job.id.slice(0, 8));
      title.append(element("small", new Date(job.created_at).toLocaleString() +
        " · " + job.file_count + (job.file_count === 1 ? " file" : " files")));
      const badge = element("span", job.summary?.gate ?? job.state, "badge");
      badge.dataset.state = job.summary?.gate ?? job.state;
      item.type = "button";
      item.setAttribute("aria-current", String(job.id === selected));
      item.append(title, badge);
      item.addEventListener("click", () => openScan(job.id));
      return item;
    });
    const active = history.contains(document.activeElement) &&
      [...history.children].indexOf(document.activeElement);
    history.replaceChildren(...items);
    if (active !== false && active >= 0) history.children[active]?.focus();
    $("history-status").textContent = items.length ? "" : "Completed and pending scans will appear here.";
  } catch (error) {
    if (generation === historyGeneration) $("history-status").textContent = error.message;
  }
}

async function openScan(id) {
  selected = id;
  const generation = ++pollGeneration;
  last = null;
  $("export").disabled = true;
  $("count").textContent = "—";
  $("total").textContent = "—";
  $("gate").textContent = "—";
  delete $("gate").dataset.state;
  $("results").replaceChildren();
  $("feedback").textContent = "Loading scan…";
  refreshHistory();
  try {
    for (;;) {
      const job = await request(scansUrl + "/" + id);
      if (generation !== pollGeneration) return;
      if (job.state === "succeeded") {
        last = job.report;
        render();
        $("feedback").textContent = "Showing scan " + id.slice(0, 8) + ".";
        $("export").disabled = false;
        break;
      }
      if (job.state === "failed") {
        $("feedback").textContent = job.error;
        break;
      }
      $("feedback").textContent = job.state === "queued" ? "Scan queued…" : "Reviewing source…";
      await new Promise(resolve => setTimeout(resolve, 600));
      if (generation !== pollGeneration) return;
    }
  } catch (error) {
    if (generation === pollGeneration) $("feedback").textContent = error.message;
  } finally {
    if (generation === pollGeneration) refreshHistory();
  }
}

async function run() {
  $("scan").disabled = true;
  $("demo").disabled = true;
  $("feedback").textContent = "Submitting scan…";
  $("export").disabled = true;
  const inputs = [$("filename"), $("source"), $("policy"), $("upload")];
  inputs.forEach(input => { input.disabled = true; });
  try {
    const files = {...uploaded};
    const name = $("filename").value.trim();
    const source = $("source").value;
    if (source.trim() || !Object.keys(files).length) {
      if (!name || !source.trim()) throw Error("Enter a file path and source, or add Python files.");
      Object.defineProperty(files, name, {value: source, enumerable: true, configurable: true});
    }
    const job = await request(scansUrl, {method:"POST",
      headers:{"Content-Type":"application/json", "Idempotency-Key":crypto.randomUUID()},
      body:JSON.stringify({files, policy:$("policy").value})});
    openScan(job.id);
  } catch (error) {
    $("feedback").textContent = error.message;
  } finally {
    $("scan").disabled = false;
    $("demo").disabled = false;
    inputs.forEach(input => { input.disabled = false; });
  }
}

function loadDemo() {
  $("filename").value = "src/client.py";
  $("source").value = demo["src/client.py"];
  uploaded = {"tests/test_digest.py": demo["tests/test_digest.py"]};
  $("upload").value = "";
  $("files").textContent = "Additional file · tests/test_digest.py";
  markStale();
}

$("upload").addEventListener("change", async (event) => {
  const incoming = [...event.target.files];
  if (!incoming.length) return;
  $("scan").disabled = true;
  $("demo").disabled = true;
  $("upload").disabled = true;
  try {
    if (incoming.length > 250 || incoming.reduce((total, file) => total + file.size, 0) > 3000000) {
      throw Error("Select up to 250 Python files within a 3 MB total budget.");
    }
    if (incoming.some(file => file.size > 160000 || !file.name.toLowerCase().endsWith(".py"))) {
      throw Error("Select Python .py files up to 160 KB each.");
    }
    const next = Object.create(null);
    for (const file of incoming) {
      if (Object.hasOwn(next, file.name)) throw Error("Choose files with distinct filenames.");
      next[file.name] = new TextDecoder("utf-8", {fatal:true}).decode(await file.arrayBuffer());
    }
    uploaded = next;
    $("source").value = "";
    $("files").textContent = incoming.map(file => file.name).join(", ");
    markStale();
  } catch (error) {
    event.target.value = "";
    $("feedback").textContent = error.message;
  } finally {
    $("scan").disabled = false;
    $("demo").disabled = false;
    $("upload").disabled = false;
  }
});
$("severity").addEventListener("change", () => { if (last) render(); });
$("scan").addEventListener("click", run);
$("demo").addEventListener("click", loadDemo);
for (const name of ["filename", "source", "policy"]) $(name).addEventListener("input", markStale);
$("export").addEventListener("click", () => {
  if (!last) return;
  const url = URL.createObjectURL(new Blob([JSON.stringify(last, null, 2)], {type:"application/json"}));
  const link = document.createElement("a");
  link.href = url;
  link.download = "patchatlas-review.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
$("refresh").addEventListener("click", refreshHistory);
loadDemo();
refreshHistory();
