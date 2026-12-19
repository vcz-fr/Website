const $ = (id) => document.getElementById(id);
const textEl = $("input-text");
const dateEl = $("input-date");
const statusEl = $("status");

// Status line for problems and notices: never written into the page itself, which autosave would then store
const setStatus = (msg = "", isError = false) => {
  statusEl.textContent = msg;
  statusEl.classList.toggle("error", isError);
};

const localDate = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const today = localDate(new Date());
dateEl.value = today;
dateEl.max = today;

const PLACEHOLDER_TODAY = textEl.placeholder;
let db;
// Only one tab may write, so that two open tabs do not overwrite each other's page
let isWriter = false;

const store = (mode = "readonly") => db.transaction("notes_os", mode).objectStore("notes_os");
const asPromise = (request) =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

function updateEditable() {
  textEl.readOnly = !(isWriter && dateEl.value === today);
}

async function displayNote(date) {
  const note = await asPromise(store().get(date));
  textEl.value = note?.text ?? "";
  textEl.placeholder = date === today ? PLACEHOLDER_TODAY : "No entry for this day.";
  updateEditable();
}

// Browsers may clear site data when disk space runs low, unless the site is allowed to persist it. Asked once a
// page has been saved, when the request makes sense to the user (Firefox shows a prompt).
let persistenceAsked = false;
async function askPersistence() {
  if (persistenceAsked || !navigator.storage?.persist) return;
  persistenceAsked = true;
  if (!(await navigator.storage.persisted()) && !(await navigator.storage.persist())) {
    setStatus("Your browser may clear these pages when space runs low: export them from time to time.");
  }
}

let saveTimer = 0;
function save() {
  clearTimeout(saveTimer);
  saveTimer = 0;
  if (!isWriter || dateEl.value !== today) return Promise.resolve();
  return new Promise((resolve) => {
    const tx = db.transaction("notes_os", "readwrite");
    tx.objectStore("notes_os").put({ date: today, text: textEl.value });
    tx.oncomplete = () => {
      if (statusEl.classList.contains("error")) setStatus();
      askPersistence();
      resolve();
    };
    // A full disk, for instance: say so instead of losing the text silently
    tx.onabort = () => {
      setStatus(`Could not save this page: ${tx.error?.message ?? "unknown error"}. Copy your text somewhere safe.`, true);
      resolve();
    };
  });
}

function becomeWriter() {
  isWriter = true;
  $("import-btn").disabled = false;
  setStatus();
  // Another tab may have written today's page in the meantime
  displayNote(dateEl.value);
}

function claimWriting() {
  if (!navigator.locks) return becomeWriter();
  const holdForever = () => new Promise(() => {});
  navigator.locks.request("wed-writer", { ifAvailable: true }, (lock) => {
    if (lock) {
      becomeWriter();
      return holdForever();
    }
    setStatus("This journal is open in another tab. This one is read-only until the other one is closed.");
    // Queued: granted as soon as the other tab closes
    navigator.locks.request("wed-writer", () => {
      becomeWriter();
      return holdForever();
    });
  });
}

// Export and import: every page as JSON, to keep a backup or move the journal to another browser
async function exportPages() {
  await save();
  const notes = await asPromise(store().getAll());
  const content = JSON.stringify({ app: "write-every-day", version: 1, notes }, null, 2);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([content], { type: "application/json" }));
  a.download = `write-every-day-${today}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}

const isNote = (n) => n && /^\d{4}-\d{2}-\d{2}$/.test(n.date) && typeof n.text === "string";

// Imported pages fill the days that have none; a day that already has a different page keeps it
async function importPages(file) {
  let notes;
  try {
    notes = JSON.parse(await file.text()).notes;
  } catch {
    notes = null;
  }
  if (!Array.isArray(notes)) {
    setStatus(`"${file.name}" is not a Write Every Day export.`, true);
    return;
  }
  const valid = notes.filter(isNote);
  await save();
  const tx = db.transaction("notes_os", "readwrite");
  const os = tx.objectStore("notes_os");
  let added = 0;
  let kept = 0;
  for (const note of valid) {
    const existing = await asPromise(os.get(note.date));
    if (!existing) {
      os.put({ date: note.date, text: note.text });
      added++;
    } else if (existing.text !== note.text) {
      kept++;
    }
  }
  tx.oncomplete = () => {
    const parts = [`Imported ${added} page${added === 1 ? "" : "s"}.`];
    if (kept) parts.push(`${kept} day${kept === 1 ? "" : "s"} already had a different page, kept as is.`);
    const skipped = notes.length - valid.length;
    if (skipped) parts.push(`${skipped} malformed entr${skipped === 1 ? "y was" : "ies were"} skipped.`);
    setStatus(parts.join(" "));
    displayNote(dateEl.value);
  };
  tx.onabort = () => setStatus(`Could not import: ${tx.error?.message ?? "unknown error"}.`, true);
}

$("export-btn").addEventListener("click", exportPages);
$("import-btn").addEventListener("click", () => {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".json,application/json";
  input.onchange = () => input.files[0] && importPages(input.files[0]);
  input.click();
});

// "input" catches every change: typing, pasting, dropping, autocorrect, cutting from a menu
textEl.addEventListener("input", () => {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 500);
});
dateEl.addEventListener("change", async () => {
  if (saveTimer) await save();
  displayNote(dateEl.value);
});

const openRequest = indexedDB.open("wed_db", 2);
openRequest.addEventListener("error", () => setStatus("The journal could not be opened.", true));
openRequest.addEventListener("upgradeneeded", (e) => {
  const upgradeDb = e.target.result;
  if (e.oldVersion < 2) {
    const objectStore = upgradeDb.createObjectStore("notes_os", { keyPath: "date" });
    objectStore.createIndex("date", "date", { unique: true });
  }
});
openRequest.addEventListener("success", () => {
  db = openRequest.result;
  db.onversionchange = () => {
    db.close();
    setStatus("The journal was updated by a newer version of this page: reload to keep writing.", true);
  };
  displayNote(today);
  claimWriting();
});
