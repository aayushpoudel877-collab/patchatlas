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
const projectUrl = "/api/v1/projects";
let projects = [];
let activeJob = null;
let reviewView = null;
const statusLabels = {open:"Open", accepted:"Accepted for review", false_positive:"False positive", fixed:"Fixed"};

function post(path, data, headers = {}) {
  return request(path, {method:"POST", headers:{"Content-Type":"application/json", ...headers},
                        body:JSON.stringify(data)});
}

function showProject() {
  const project = projects.find(item => item.id === $("project").value);
  $("project-description").textContent = project ? (project.description || "Review and compare project revisions.") :
    "Group scans by project and compare revisions.";
  $("project-id").textContent = project ? "Project ID · " + project.id : "";
  $("revision-row").hidden = !project;
  refreshHistory();
}

async function loadProjects(preferred = $("project").value) {
  try {
    const result = await request(projectUrl);
    projects = result.projects;
    $("project").replaceChildren(new Option("Quick review", ""), ...projects.map(p => new Option(p.name, p.id)));
    $("project").value = projects.some(p => p.id === preferred) ? preferred : "";
    showProject();
  } catch (error) {
    $("project-status").textContent = error.message;
  }
}

async function createProject() {
  const button = $("create-project");
  button.disabled = true;
  try {
    const project = await post(projectUrl, {name:$("project-name").value, description:$("project-note").value});
    $("project-form").open = false;
    $("project-name").value = "";
    $("project-note").value = "";
    $("project-status").textContent = "Created " + project.name + ".";
    await loadProjects(project.id);
    $("revision").focus();
  } catch (error) {
    $("project-status").textContent = error.message;
  } finally {
    button.disabled = false;
  }
}

function actionableDetails(name, callback) {
  const details = element("details", "");
  const body = element("div", "", "review-entries");
  details.append(element("summary", name), body);
  details.addEventListener("toggle", async () => {
    if (!details.open || body.childElementCount) return;
    body.replaceChildren(element("p", "Loading…"));
    try { await callback(body); }
    catch (error) { body.replaceChildren(element("p", error.message)); }
  });
  return details;
}

function decisionEditor(item) {
  const scanId = selected;
  const current = item.decision;
  const details = element("details", "");
  const status = element("select", "");
  status.setAttribute("aria-label", "Decision");
  status.append(...Object.entries(statusLabels).map(([value,label]) => new Option(label,value)));
  status.value = current?.status ?? "open";
  const note = element("input", "");
  note.maxLength = 400;
  note.placeholder = "Explain the decision";
  note.setAttribute("aria-label", "Decision note");
  const save = element("button", "Save decision", "secondary");
  const message = element("p", "");
  message.setAttribute("role", "status");
  save.addEventListener("click", async () => {
    save.disabled = true;
    try {
      await post(scansUrl + "/" + scanId + "/decisions", {
        finding_key:item.key, status:status.value, note:note.value, expected_version:current?.version ?? 0,
      });
      if (selected === scanId) await reloadReview(scanId);
    } catch (error) {
      message.textContent = error.message;
    } finally {
      save.disabled = false;
    }
  });
  details.append(element("summary", "Record decision"), element("p", "Decision", "field"), status,
    element("p", "Reviewer note", "field"), note, save, message);
  return details;
}

function reviewControls(item) {
  const scanId = selected;
  const parts = [element("small",
    [item.change, statusLabels[item.decision?.status ?? "open"]].filter(Boolean).join(" · "), "review-state")];
  if (item.decision) parts.push(element("p", item.decision.note));
  parts.push(decisionEditor(item), actionableDetails("Decision history", async (list) => {
    const {decisions} = await request(scansUrl + "/" + scanId + "/decisions/" + item.key);
    const entries = decisions.map(row => element("p", "v" + row.version + " · " + statusLabels[row.status] +
      " · " + new Date(row.created_at).toLocaleString() + " · " + row.note));
    list.replaceChildren(...(entries.length ? entries : [element("p", "No decisions recorded.")]));
  }));
  return parts;
}

function renderReviewTools() {
  $("review-tools").hidden = !activeJob;
  if (!activeJob) return;
  $("active-review").textContent = activeJob.revision ?
    (reviewView?.project?.name ?? "Project") + " / " + activeJob.revision : "Quick review";
  const isBaseline = reviewView?.project.baseline_scan_id === selected;
  $("baseline").hidden = !reviewView || isBaseline || !last.scanned || !!last.diagnostics.length;
  const comparison = reviewView?.comparison;
  $("comparison").textContent = isBaseline ? "Project baseline" : comparison ?
    comparison.new + " new · " + comparison.unchanged + " unchanged · " + comparison.resolved + " resolved" :
    reviewView?.comparison_note ?? (reviewView ? "Choose a complete scan as the project baseline." : "");
  const resolved = reviewView?.resolved ?? [];
  $("resolved").replaceChildren(...(resolved.length ? [actionableDetails("Resolved since baseline", list => {
    list.replaceChildren(...resolved.map(row => element("p", row.rule + " · " + row.path)));
  })] : []));
}

async function reloadReview(scanId) {
  const view = await request(scansUrl + "/" + scanId + "/review");
  if (selected !== scanId) return;
  reviewView = view;
  renderReviewTools();
  render();
}

async function setBaseline() {
  const scanId = selected;
  const button = $("baseline");
  button.disabled = true;
  try {
    await post(projectUrl + "/" + reviewView.project.id + "/baseline", {scan_id:scanId});
    if (selected === scanId) await reloadReview(scanId);
  } catch (error) {
    if (selected === scanId) $("review-status").textContent = error.message;
  } finally {
    button.disabled = false;
  }
}

async function previewPolicy() {
  const scanId = selected;
  $("preview").disabled = true;
  $("review-status").textContent = "Compiling policy…";
  $("preview-results").replaceChildren();
  try {
    const result = await post(scansUrl + "/" + scanId + "/policy-preview", {policy:$("policy").value});
    if (selected !== scanId) return;
    $("review-status").textContent = "Preview · " + result.previous_gate + " → " + result.gate +
      " · " + result.changed.length + " changed";
    $("preview-results").replaceChildren(...result.changed.slice(0, 25).map(row => element("div",
      row.path + ":" + row.line + " · " + row.rule + " · " +
      (row.after.length ? row.after.join(" / ") : "Gate reasons cleared"), "meta")));
    if (result.changed.length > 25) $("preview-results").append(element("p", "Showing 25 changed findings.", "hint"));
  } catch (error) {
    if (selected === scanId) $("review-status").textContent = error.message;
  } finally {
    $("preview").disabled = false;
  }
}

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
  const entries = reviewView ? reviewView.findings.map(item => ({item, row:item.finding})) :
    last.findings.map(row => ({row}));
  const findings = entries.filter(({row}) => !severity || row.severity === severity);
  if (!findings.length) {
    list.append(element("p", "No findings match this review view.", "empty"));
  }
  for (const {item, row} of findings) {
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
    card.append(sources, actionableDetails("Remediation checklist", async body => {
      const guidance = await post("/api/v1/guidance", {rule:row.rule});
      const links = element("ul", "");
      for (const [index, source] of guidance.sources.entries()) {
        const line = element("li", "");
        const link = element("a", "[" + (index + 1) + "] " + source.title);
        link.href = source.url;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        line.append(link);
        links.append(line);
      }
      body.replaceChildren(element("p", guidance.answer), links);
    }));
    if (item) card.append(...reviewControls(item));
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
    const projectId = $("project").value;
    const {scans} = await request(scansUrl + (projectId ? "?project=" + encodeURIComponent(projectId) : ""));
    if (generation !== historyGeneration) return;
    const items = scans.map(job => {
      const item = element("button", "", "secondary history-item");
      const title = element("span", job.revision || "Scan " + job.id.slice(0, 8));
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
  activeJob = null;
  reviewView = null;
  $("review-tools").hidden = true;
  $("review-status").textContent = "";
  $("preview-results").replaceChildren();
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
        activeJob = job;
        if (job.project_id) {
          const view = await request(scansUrl + "/" + id + "/review");
          if (generation !== pollGeneration) return;
          reviewView = view;
        }
        renderReviewTools();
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
  const inputs = [$("filename"), $("source"), $("policy"), $("upload"), $("revision"), $("project"), $("create-project")];
  inputs.forEach(input => { input.disabled = true; });
  try {
    const files = {...uploaded};
    const name = $("filename").value.trim();
    const source = $("source").value;
    if (source.trim() || !Object.keys(files).length) {
      if (!name || !source.trim()) throw Error("Enter a file path and source, or add Python files.");
      Object.defineProperty(files, name, {value: source, enumerable: true, configurable: true});
    }
    const projectId = $("project").value;
    const payload = {files, policy:$("policy").value};
    if (projectId) Object.assign(payload, {project_id:projectId, revision:$("revision").value.trim()});
    const job = await post(scansUrl, payload, {"Idempotency-Key":crypto.randomUUID()});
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
$("project").addEventListener("change", showProject);
$("create-project").addEventListener("click", createProject);
$("baseline").addEventListener("click", setBaseline);
$("preview").addEventListener("click", previewPolicy);
loadDemo();
loadProjects();
