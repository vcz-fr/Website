import { stringifyCSV, toCSVField, charLength, regexFlags } from "/apps/batch-replace/engine.mjs";

// A corrupted or missing entry falls back to the default instead of stopping the app
const loadJSON = (key, fallback) => {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
};

const DEFAULT_SETTINGS = {
  maxLength: 30,
  caseSensitive: false,
  globalMatch: true,
  stripDiacritics: true,
  unicode: false,
  csvBom: false,
};

let rules = loadJSON("vczbr_rules", []);
if (!Array.isArray(rules)) rules = [];
// Settings added since a visitor last saved theirs take their default
let settings = { ...DEFAULT_SETTINGS, ...loadJSON("vczbr_settings", {}) };
let processedInputs = [];
let processedOutputs = [];

const DOM = {
  inputLabels: document.getElementById("input-labels"),
  rulesContainer: document.getElementById("rules-container"),
  outputRows: document.getElementById("output-rows"),
  comparisonView: document.getElementById("view-comparison"),
  settings: {
    maxLength: document.getElementById("setting-max-length"),
    caseSensitive: document.getElementById("setting-case-sensitive"),
    globalMatch: document.getElementById("setting-global"),
    stripDiacritics: document.getElementById("setting-strip-diacritics"),
    unicode: document.getElementById("setting-unicode"),
    csvBom: document.getElementById("setting-csv-bom"),
  },
  templates: {
    ruleRow: document.getElementById("rule-row-template"),
    outputRow: document.getElementById("output-row-template"),
  },
  buttons: {
    process: document.getElementById("process-btn"),
    addRule: document.getElementById("add-rule"),
    exportRules: document.getElementById("export-rules-btn"),
    importRules: document.getElementById("import-rules-btn"),
    importCSV: document.getElementById("import-csv-btn"),
    clearRules: document.getElementById("clear-rules-btn"),
    exportInputs: document.getElementById("export-inputs-btn"),
    exportOutputs: document.getElementById("export-outputs-btn"),
  },
  dialog: {
    element: document.getElementById("message-dialog"),
    text: document.getElementById("message-text"),
    cancel: document.getElementById("message-cancel"),
  },
  tabs: document.querySelectorAll(".tab-btn"),
  views: document.querySelectorAll(".view-section"),
};

// alert() and confirm() replacements. Resolves to true for OK, false for Cancel or Escape.
function showDialog(text, { cancellable = false } = {}) {
  const { element, cancel } = DOM.dialog;
  DOM.dialog.text.textContent = text;
  cancel.hidden = !cancellable;
  element.returnValue = "";
  element.showModal();
  // Confirmations guard destructive actions: Enter right away must not confirm them
  if (cancellable) cancel.focus();
  return new Promise((resolve) => {
    element.addEventListener("close", () => resolve(element.returnValue === "ok"), { once: true });
  });
}
const showMessage = (text) => showDialog(text);
const confirmDialog = (text) => showDialog(text, { cancellable: true });

DOM.settings.maxLength.value = settings.maxLength;
for (const [key, element] of Object.entries(DOM.settings)) {
  if (element.type === "checkbox") element.checked = settings[key];
}

const saveState = () => {
  localStorage.setItem("vczbr_rules", JSON.stringify(rules));
  localStorage.setItem("vczbr_settings", JSON.stringify(settings));
};

// The pasted strings survive a reload too; too large for storage, they simply are not kept
DOM.inputLabels.value = localStorage.getItem("vczbr_input") ?? "";
let saveInputTimer = 0;
const saveInput = () => {
  clearTimeout(saveInputTimer);
  saveInputTimer = 0;
  try {
    localStorage.setItem("vczbr_input", DOM.inputLabels.value);
  } catch {
    localStorage.removeItem("vczbr_input");
  }
};
// Typing saves once it pauses: the whole input is written each time, which adds up on large inputs and slow devices
const scheduleSaveInput = () => {
  clearTimeout(saveInputTimer);
  saveInputTimer = setTimeout(saveInput, 300);
};
// Leaving or hiding the page saves at once, so that a reload within the pause keeps the last keystrokes
const flushInput = () => saveInputTimer && saveInput();
addEventListener("pagehide", flushInput);
document.addEventListener("visibilitychange", () => document.hidden && flushInput());

// The error message of a rule's pattern, or null when it compiles
const regexError = (pattern) => {
  try {
    new RegExp(pattern, regexFlags(settings));
    return null;
  } catch (e) {
    return e.message;
  }
};

// Results stay in step with the input, rules and settings once a first run produced them
let rerunTimer;
const scheduleRerun = () => {
  if (!processedInputs.length) return;
  clearTimeout(rerunTimer);
  rerunTimer = setTimeout(() => processStatements({ interactive: false }), 300);
};

DOM.inputLabels.addEventListener("input", () => {
  scheduleSaveInput();
  scheduleRerun();
});

Object.entries(DOM.settings).forEach(([key, element]) => {
  element.addEventListener("change", (e) => {
    settings[key] = key === "maxLength" ? parseInt(e.target.value) || 30 : e.target.checked;
    saveState();
    if (key === "maxLength") requestTableRender();
    else if (key === "csvBom") return;
    else {
      // Flags change which patterns are valid, e.g. Unicode mode rejects some escapes
      validateRules();
      scheduleRerun();
    }
  });
});

DOM.buttons.addRule.addEventListener("click", () => {
  rules.push({ match: "", replace: "", enabled: true });
  saveState();
  renderRules();
});

DOM.buttons.clearRules.addEventListener("click", async () => {
  if (await confirmDialog("Are you sure you want to clear all text replacement rules? This action cannot be undone.")) {
    rules = [];
    saveState();
    renderRules();
    scheduleRerun();
  }
});

// Drag to reorder, with Pointer Events so that mouse, touch and pen behave the same. The dragged rule's slot keeps its
// place as a skeleton, a copy follows the pointer and a line shows where the rule would land. Escape cancels.
function startRuleDrag(e, from) {
  if (e.button !== 0) return;
  e.preventDefault();
  const container = DOM.rulesContainer;
  const rows = [...container.querySelectorAll(".rule-row")];
  const source = rows[from];
  const handle = e.currentTarget;
  handle.setPointerCapture(e.pointerId);

  const sourceRect = source.getBoundingClientRect();
  const grabOffset = e.clientY - sourceRect.top;
  const ghost = source.cloneNode(true);
  // Copies do not carry the fields' current values, only their attributes
  ghost.querySelectorAll("input").forEach((input, i) => {
    const original = source.querySelectorAll("input")[i];
    if (input.type === "checkbox") input.checked = original.checked;
    else input.value = original.value;
  });
  ghost.classList.add("drag-ghost");
  ghost.inert = true;
  ghost.style.width = `${sourceRect.width}px`;
  ghost.style.left = `${sourceRect.left}px`;
  document.body.append(ghost);

  const line = document.createElement("div");
  line.className = "drop-line";
  document.body.append(line);

  source.classList.add("is-drag-source");
  document.body.classList.add("is-dragging-rule");

  let pointerY = e.clientY;
  let slot = from; // Insertion point: before rule "slot"; rules.length means after the last one
  let scrollFrame = 0;

  const gap = parseFloat(getComputedStyle(source).marginBottom) / 2;
  line.style.left = `${sourceRect.left}px`;
  line.style.width = `${sourceRect.width}px`;

  function update() {
    ghost.style.top = `${pointerY - grabOffset}px`;
    slot = rows.length;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i].getBoundingClientRect();
      if (pointerY < r.top + r.height / 2) {
        slot = i;
        break;
      }
    }
    // Before or after itself, the rule stays where it is, which the skeleton already shows; a line scrolled out of
    // the list is not shown either
    const box = container.getBoundingClientRect();
    const y =
      slot === rows.length ? rows.at(-1).getBoundingClientRect().bottom + gap : rows[slot].getBoundingClientRect().top - gap;
    line.hidden = slot === from || slot === from + 1 || y < box.top || y > box.bottom;
    line.style.top = `${y}px`;
  }

  // Near the top or bottom edge of the list, it scrolls, faster closer to the edge
  function autoScroll() {
    const rect = container.getBoundingClientRect();
    const edge = Math.min(48, rect.height / 4);
    let speed = 0;
    if (pointerY < rect.top + edge) speed = -Math.ceil((rect.top + edge - pointerY) / 4);
    else if (pointerY > rect.bottom - edge) speed = Math.ceil((pointerY - (rect.bottom - edge)) / 4);
    if (speed) {
      container.scrollTop += speed;
      update();
    }
    scrollFrame = requestAnimationFrame(autoScroll);
  }

  const onMove = (ev) => {
    pointerY = ev.clientY;
    update();
  };
  const onKey = (ev) => {
    if (ev.key === "Escape") finish(false);
  };
  const finish = (drop) => {
    cancelAnimationFrame(scrollFrame);
    handle.removeEventListener("pointermove", onMove);
    handle.removeEventListener("pointerup", onUp);
    handle.removeEventListener("pointercancel", onCancel);
    document.removeEventListener("keydown", onKey);
    ghost.remove();
    line.remove();
    source.classList.remove("is-drag-source");
    document.body.classList.remove("is-dragging-rule");
    if (drop && slot !== from && slot !== from + 1) {
      const [rule] = rules.splice(from, 1);
      rules.splice(slot > from ? slot - 1 : slot, 0, rule);
      saveState();
      renderRules();
      scheduleRerun();
    }
  };
  const onUp = () => finish(true);
  const onCancel = () => finish(false);

  handle.addEventListener("pointermove", onMove);
  handle.addEventListener("pointerup", onUp);
  handle.addEventListener("pointercancel", onCancel);
  document.addEventListener("keydown", onKey);
  update();
  scrollFrame = requestAnimationFrame(autoScroll);
}

const showRuleValidity = (input, pattern) => {
  const error = pattern === "" ? null : regexError(pattern);
  input.classList.toggle("invalid", error !== null);
  input.title = error ?? "";
};

const validateRules = () => {
  DOM.rulesContainer.querySelectorAll(".input-match").forEach((input, i) => showRuleValidity(input, rules[i].match));
};

// Match counts from the last run, by rule index; updated in place so that typing in a rule keeps its focus
let ruleMatches = [];
const showRuleMatches = () => {
  DOM.rulesContainer.querySelectorAll(".rule-matches").forEach((el, i) => {
    const count = ruleMatches[i];
    el.textContent = count === undefined ? "" : `${count} match${count === 1 ? "" : "es"}`;
  });
};

const renderRules = () => {
  DOM.rulesContainer.innerHTML = "";

  rules.forEach((rule, index) => {
    const clone = DOM.templates.ruleRow.content.cloneNode(true);

    const matchInput = clone.querySelector(".input-match");
    const replaceInput = clone.querySelector(".input-replace");
    const delBtn = clone.querySelector(".btn-delete");
    const enabledBox = clone.querySelector(".rule-enabled");

    // Rules saved or exported before this switch existed have no "enabled" field: they are on
    enabledBox.checked = rule.enabled !== false;
    enabledBox.addEventListener("change", () => {
      rules[index].enabled = enabledBox.checked;
      saveState();
      scheduleRerun();
    });
    matchInput.value = rule.match;
    replaceInput.value = rule.replace;
    showRuleValidity(matchInput, rule.match);

    matchInput.addEventListener("input", (e) => {
      rules[index].match = e.target.value;
      showRuleValidity(matchInput, e.target.value);
      saveState();
      scheduleRerun();
    });
    replaceInput.addEventListener("input", (e) => {
      rules[index].replace = e.target.value;
      saveState();
      scheduleRerun();
    });

    clone.querySelector(".drag-handle").addEventListener("pointerdown", (e) => startRuleDrag(e, index));
    delBtn.addEventListener("click", () => {
      rules.splice(index, 1);
      saveState();
      renderRules();
      scheduleRerun();
    });

    DOM.rulesContainer.appendChild(clone);
  });
  // Counts belong to rule positions of the last run: stale after a reorder or deletion until the next one
  ruleMatches = [];
  showRuleMatches();
};

function fileExport(content, suggestedName, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = suggestedName;
  a.click();
  // Revoking at once can cancel the download in some browsers
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}

// Excel reads a CSV file as UTF-8 only when it starts with a byte order mark
const csvContent = (values) => (settings.csvBom ? "\uFEFF" : "") + stringifyCSV(values);

DOM.buttons.exportRules.addEventListener("click", () =>
  fileExport(JSON.stringify(rules, null, 2), "replacement_rules.json", "application/json")
);

DOM.buttons.exportInputs.addEventListener("click", () => {
  if (!processedInputs.length) return showMessage("No inputs to export.");
  fileExport(csvContent(processedInputs), "original.csv", "text/csv");
});

DOM.buttons.exportOutputs.addEventListener("click", () => {
  if (!processedOutputs.length) return showMessage("No outputs to export.");
  fileExport(csvContent(processedOutputs), "processed.csv", "text/csv");
});

DOM.buttons.importRules.addEventListener("click", () => {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".json";
  input.onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      parseImportedRules(await file.text());
    } catch {
      showMessage(`Could not read "${file.name}".`);
    }
  };
  input.click();
});

// Excel saves "CSV" in the system's legacy encoding unless "CSV UTF-8" is chosen: text that is not valid UTF-8 is read
// as Windows-1252, the Western European one. A UTF-8 byte order mark is dropped by the decoder.
function decodeText(bytes) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

DOM.buttons.importCSV.addEventListener("click", () => {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".csv,.txt,text/csv,text/plain";
  input.onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    let text;
    try {
      text = decodeText(await file.arrayBuffer());
    } catch {
      showMessage(`Could not read "${file.name}".`);
      return;
    }
    if (DOM.inputLabels.value.trim() && !(await confirmDialog(`Replace the current strings with the contents of "${file.name}"?`))) {
      return;
    }
    DOM.inputLabels.value = text;
    saveInput();
    scheduleRerun();
  };
  input.click();
});

function parseImportedRules(jsonText) {
  let importedRules;
  try {
    importedRules = JSON.parse(jsonText);
  } catch {
    showMessage("This file is not valid JSON. Expected an array of rules, as exported from this page.");
    return;
  }
  if (!Array.isArray(importedRules)) {
    showMessage("This file does not contain a list of rules. Expected an array of rules, as exported from this page.");
    return;
  }
  const valid = importedRules.filter(
    (r) =>
      r &&
      typeof r.match === "string" &&
      typeof r.replace === "string" &&
      (r.enabled === undefined || typeof r.enabled === "boolean")
  );
  rules = rules.concat(valid);
  saveState();
  renderRules();
  scheduleRerun();
  const skipped = importedRules.length - valid.length;
  if (skipped > 0) {
    showMessage(`Imported ${valid.length} rule${valid.length === 1 ? "" : "s"}; skipped ${skipped} malformed entr${skipped === 1 ? "y" : "ies"}.`);
  }
}

// ARIA tabs: only the selected tab is in the Tab order; arrow keys, Home and End move between tabs and show them
const switchTab = (targetId) => {
  DOM.tabs.forEach((b) => {
    const selected = b.dataset.target === targetId;
    b.classList.toggle("active", selected);
    b.ariaSelected = String(selected);
    b.tabIndex = selected ? 0 : -1;
  });
  DOM.views.forEach((v) => v.classList.toggle("active", v.id === targetId));
  if (targetId === DOM.comparisonView.id && tableDirty) renderTable();
};
DOM.tabs.forEach((btn, i) => {
  btn.addEventListener("click", () => switchTab(btn.dataset.target));
  btn.addEventListener("keydown", (e) => {
    const last = DOM.tabs.length - 1;
    const target = { ArrowRight: i === last ? 0 : i + 1, ArrowLeft: i === 0 ? last : i - 1, Home: 0, End: last }[e.key];
    if (target === undefined) return;
    e.preventDefault();
    DOM.tabs[target].focus();
    switchTab(DOM.tabs[target].dataset.target);
  });
});

// The rules run in a worker. A new run cancels the one in progress, and a run that exceeds the time limit, such as a
// pattern with catastrophic backtracking, is stopped by terminating the worker.
const RUN_TIMEOUT_MS = 15_000;
let worker = null;
let pendingRun = null;
let runId = 0;

function stopWorker() {
  worker?.terminate();
  worker = null;
}

function runRules(text) {
  if (pendingRun) {
    clearTimeout(pendingRun.timer);
    pendingRun.reject(new Error("cancelled"));
    stopWorker();
  }
  if (!worker) {
    worker = new Worker("/apps/batch-replace/worker.mjs", { type: "module" });
    worker.onmessage = ({ data }) => {
      if (!pendingRun || data.id !== pendingRun.id) return;
      clearTimeout(pendingRun.timer);
      pendingRun.resolve(data);
      pendingRun = null;
    };
  }
  return new Promise((resolve, reject) => {
    const id = ++runId;
    const timer = setTimeout(() => {
      pendingRun = null;
      stopWorker();
      reject(new Error("timeout"));
    }, RUN_TIMEOUT_MS);
    pendingRun = { id, resolve, reject, timer };
    worker.postMessage({ id, text, rules, settings });
  });
}

// interactive: a run started from the button, which reports problems and shows the results. Automatic re-runs
// stay silent and leave the current tab alone.
async function processStatements({ interactive = true } = {}) {
  // A re-run still waiting would cancel this one and, being silent, drop its tab switch and messages
  if (interactive) clearTimeout(rerunTimer);
  const rawText = DOM.inputLabels.value;

  if (!rawText.trim()) {
    processedInputs = [];
    processedOutputs = [];
    requestTableRender();
    if (interactive) {
      await showMessage("Please paste data into the import field first.");
      switchTab("view-import");
    }
    return;
  }

  if (interactive) {
    DOM.buttons.process.disabled = true;
    DOM.buttons.process.textContent = "Running…";
  }
  let result;
  try {
    result = await runRules(rawText);
  } catch (e) {
    if (e.message === "timeout") {
      showMessage(
        `Processing was stopped after ${RUN_TIMEOUT_MS / 1000} seconds. A rule may be too slow on this input: ` +
          "patterns with nested repetitions, such as (a+)+, can take exponential time."
      );
    }
    return; // Cancelled by a newer run: that one reports
  } finally {
    if (interactive) {
      DOM.buttons.process.disabled = false;
      DOM.buttons.process.textContent = "Run process";
    }
  }

  processedInputs = result.inputs;
  processedOutputs = result.outputs;
  ruleMatches = result.ruleMatches;
  showRuleMatches();
  requestTableRender();
  if (interactive) {
    const invalid = result.invalidRules;
    if (invalid.length) {
      await showMessage(`Skipped invalid rule${invalid.length === 1 ? "" : "s"} #${invalid.join(", #")}. See the Rules tab.`);
    }
    switchTab("view-comparison");
  }
}

DOM.buttons.process.addEventListener("click", () => processStatements());

// Every row is in the page, so the browser's own find (⌘+F / Ctrl+F) sees all of them. Rows are grouped in blocks
// that skip layout and paint while off-screen (content-visibility, which find still searches and reveals): a scroll
// lays out a few blocks instead of every row. A block's size is estimated from its text, which is monospace, until
// it is first drawn. Blocks are added one per task, so the page stays responsive while a large result is built.
// The table is built only while its tab is shown.
const BLOCK_ROWS = 200;
let tableDirty = true;
let renderGeneration = 0;
const table = { container: document.querySelector(".table-container"), metrics: null, blocks: [] };

function requestTableRender() {
  tableDirty = true;
  if (DOM.comparisonView.classList.contains("active")) renderTable();
}

function buildRow(i) {
  const outputStr = processedOutputs[i];
  const length = charLength(outputStr);
  const state = length <= settings.maxLength ? "length-ok" : "length-exceeded";

  const row = DOM.templates.outputRow.content.firstElementChild.cloneNode(true);
  const [original, processed, lengthCell] = row.children;
  original.textContent = toCSVField(processedInputs[i]);
  processed.textContent = toCSVField(outputStr);
  processed.classList.add(state);
  lengthCell.textContent = length;
  lengthCell.classList.add(state);
  return row;
}

// Single-line row height, line height and characters per line, measured on a sample row
function measureMetrics() {
  const probe = buildRow(0);
  probe.style.visibility = "hidden";
  const cell = probe.children[1];
  cell.textContent = "x";
  DOM.outputRows.append(probe);
  const oneLine = probe.offsetHeight;
  cell.textContent = "x\nx";
  const lineHeight = probe.offsetHeight - oneLine;
  const style = getComputedStyle(cell);
  const contentWidth = cell.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  const context = document.createElement("canvas").getContext("2d");
  context.font = `${style.fontSize} ${style.fontFamily}`;
  const charWidth = context.measureText("x").width || 8;
  probe.remove();
  return { oneLine, lineHeight, charsPerLine: Math.max(1, Math.floor(contentWidth / charWidth)) };
}

const lineCount = (text, charsPerLine) => {
  let lines = 0;
  for (const segment of text.split("\n")) lines += Math.max(1, Math.ceil(segment.length / charsPerLine));
  return lines;
};

function estimateBlockHeight(start) {
  const { oneLine, lineHeight, charsPerLine } = table.metrics;
  const end = Math.min(start + BLOCK_ROWS, processedInputs.length);
  let height = 0;
  for (let i = start; i < end; i++) {
    const lines = Math.max(
      lineCount(toCSVField(processedInputs[i]), charsPerLine),
      lineCount(toCSVField(processedOutputs[i]), charsPerLine)
    );
    height += oneLine + (lines - 1) * lineHeight;
  }
  return height;
}

// "auto" keeps a drawn block's real size; the estimate only stands until then
const sizeBlock = (block, start) => {
  block.style.containIntrinsicSize = `auto ${Math.round(estimateBlockHeight(start))}px`;
};

function renderTable() {
  const generation = ++renderGeneration;
  tableDirty = false;
  table.blocks = [];
  DOM.outputRows.replaceChildren();

  if (processedInputs.length === 0) {
    const empty = document.createElement("div");
    empty.className = "table-empty";
    empty.textContent = "No strings processed yet. Paste them in the Import tab, then press Run process.";
    DOM.outputRows.append(empty);
    return;
  }

  table.metrics = measureMetrics();
  let next = 0;
  const appendBlock = () => {
    if (generation !== renderGeneration) return; // A newer render took over
    const start = next;
    const end = Math.min(start + BLOCK_ROWS, processedInputs.length);
    const block = document.createElement("div");
    block.className = "output-block";
    block.role = "presentation";
    sizeBlock(block, start);
    for (; next < end; next++) block.append(buildRow(next));
    DOM.outputRows.append(block);
    table.blocks.push(block);
    if (next < processedInputs.length) setTimeout(appendBlock, 0);
  };
  appendBlock();
}

// A new width changes how text wraps: estimates for blocks not drawn yet start over
let lastWidth = 0;
new ResizeObserver(([entry]) => {
  const width = entry.contentRect.width;
  if (width === lastWidth || !table.blocks.length || !DOM.comparisonView.classList.contains("active")) return;
  lastWidth = width;
  table.metrics = measureMetrics();
  table.blocks.forEach((block, k) => sizeBlock(block, k * BLOCK_ROWS));
}).observe(table.container);

renderRules();
renderTable();
