import * as pdfjsLib from "/apps/pdf-recombine/pdf.min.mjs";
import { readZip, readEntry, createZip } from "/apps/pdf-recombine/zip.mjs";
pdfjsLib.GlobalWorkerOptions.workerSrc = '/apps/pdf-recombine/pdf.worker.min.mjs';
// Draws pages off the main thread (OffscreenCanvas); pdf.js falls back to the main thread where unavailable
pdfjsLib.GlobalWorkerOptions.rendererSrc = '/apps/pdf-recombine/pdf.renderer.min.mjs';

const generateId = () => window.crypto && crypto.randomUUID ? crypto.randomUUID() : 'id_' + Math.random().toString(36).substring(2, 9);

const state = {
    globalPdfs: {},
    globalPages: [],
    pagesById: new Map(),
    groups: [],
    groupColors: ['#ef4444', '#f59e0b', '#10b981', '#3b82f6', '#8b5cf6', '#ec4899', '#14b8a6', '#f97316'],
    lastSelectedPage: null,
    activePage: null, // The page holding keyboard focus in the grid
    draggedPages: new Set()
};

// DOM
const views = {
    upload: document.getElementById('upload-view'),
    workspace: document.getElementById('workspace-view'),
    resetBtn: document.getElementById('reset-btn'),
    overlay: document.getElementById('overlay'),
    overlayText: document.getElementById('overlay-text'),
    messageDialog: document.getElementById('message-dialog'),
    messageText: document.getElementById('message-text'),
    messageCancel: document.getElementById('message-cancel')
};
const containers = {
    grid: document.getElementById('pages-grid'),
    groups: document.getElementById('groups-container')
};
const els = {
    addGroupBtn: document.getElementById('add-group-btn'),
    exportBtn: document.getElementById('export-btn'),
    selectionStatus: document.getElementById('selection-status'),
    dropZone: document.getElementById('drop-zone'),
    fileInput: document.getElementById('file-input'),
    groupCardTemplate: document.getElementById('group-card-template'),
    gridSize: document.getElementById('grid-size')
};

// Thumbnails are drawn by pdf.js' renderer worker, at the size they are displayed, and only once near the viewport:
// pages scrolled past quickly are never drawn, and a page only shows up in the queue while it is in view.
const MAX_RENDER_WIDTH = 1600;
const RENDER_CONCURRENCY = 2;
const renderQueue = new Map(); // page id -> page, in the order they came into view
let rendersInFlight = 0;

// Pixel width a thumbnail needs now: its column width at the device's pixel density
function neededRenderWidth() {
    const thumb = containers.grid.querySelector('.thumbnail-container');
    return Math.min(MAX_RENDER_WIDTH, Math.ceil((thumb ? thumb.clientWidth : 160) * devicePixelRatio));
}

// Sharper renders only when the thumbnail grew noticeably, e.g. after reducing the column count
const needsRender = (page, width) => page._renderedWidth * 1.25 < width;

function renderThumbnail(page, width) {
    const viewport = page._pdfPage.getViewport({ scale: width / page._baseWidth });
    // Drawn into a fresh canvas swapped in when done, so that re-rendering never blanks a thumbnail
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    canvas.className = 'thumbnail-canvas';
    canvas.dataset.pageId = page.id;

    return page._pdfPage.render({ canvas, viewport }).promise
        .then(() => {
            page.canvas.replaceWith(canvas);
            page.canvas = canvas;
        })
        .catch(err => console.warn('Render error', err))
        .finally(() => {
            page._renderedWidth = width; // also on failure: a broken page is not retried endlessly
            page._pdfPage.cleanup();
        });
}

// Visible pages first, then those in the pre-render margin, closest first
function nextInQueue() {
    const view = containers.grid.getBoundingClientRect();
    let next = null, nextDistance = Infinity;
    for (const page of renderQueue.values()) {
        // The wrapper, not the canvas: content-visibility may skip laying out the canvas
        const box = (page.el ?? page.canvas).getBoundingClientRect();
        const distance = Math.max(0, view.top - box.bottom, box.top - view.bottom);
        if (distance < nextDistance) [next, nextDistance] = [page, distance];
        if (distance === 0) break;
    }
    return next;
}

function pumpRenderQueue() {
    if (rendersInFlight >= RENDER_CONCURRENCY || renderQueue.size === 0) return;
    const width = neededRenderWidth();
    while (rendersInFlight < RENDER_CONCURRENCY && renderQueue.size > 0) {
        const page = nextInQueue();
        renderQueue.delete(page.id);
        if (page._rendering) continue;
        if (!needsRender(page, width)) {
            pageRenderObserver.unobserve(page.canvas);
            continue;
        }
        const observed = page.canvas;
        page._rendering = true;
        rendersInFlight++;
        renderThumbnail(page, width).finally(() => {
            page._rendering = false;
            rendersInFlight--;
            pageRenderObserver.unobserve(observed);
            // The grid may have been resized meanwhile
            if (needsRender(page, neededRenderWidth())) pageRenderObserver.observe(page.canvas);
            pumpRenderQueue();
        });
    }
}

const pageRenderObserver = new IntersectionObserver(entries => {
    for (const entry of entries) {
        const page = state.pagesById.get(entry.target.dataset.pageId);
        if (!page) continue;
        if (entry.isIntersecting) renderQueue.set(page.id, page);
        else renderQueue.delete(page.id);
    }
    pumpRenderQueue();
}, { root: containers.grid, rootMargin: '400px' });

// Upload: a native file picker and drop zone
const MAX_FILE_SIZE = 100 * 1024 * 1024;
const isZip = file => /\.zip$/i.test(file.name) || file.type === 'application/zip';
const isPdf = file => /\.pdf$/i.test(file.name) || file.type === 'application/pdf';

async function acceptFiles(files) {
    const accepted = [], rejected = [];
    for (const file of files) {
        if (!isZip(file) && !isPdf(file)) rejected.push(`${file.name}: not a PDF or ZIP file`);
        else if (file.size > MAX_FILE_SIZE) rejected.push(`${file.name}: larger than 100MB`);
        else accepted.push(file);
    }
    if (rejected.length) await showMessage(`Skipped:\n${rejected.join('\n')}`);
    if (accepted.length) loadFiles(accepted);
}

els.fileInput.addEventListener('change', () => {
    acceptFiles([...els.fileInput.files]);
    els.fileInput.value = ''; // Picking the same file again still fires change
});

els.dropZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    els.dropZone.classList.add('drag-active');
});
els.dropZone.addEventListener('dragleave', (e) => {
    if (!els.dropZone.contains(e.relatedTarget)) els.dropZone.classList.remove('drag-active');
});
els.dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    els.dropZone.classList.remove('drag-active');
    acceptFiles([...e.dataTransfer.files]);
});

async function loadFiles(files) {
    showOverlay("Reading metadata...");
    views.upload.classList.add('hidden');
    views.workspace.classList.remove('hidden');
    views.resetBtn.classList.remove('hidden');

    if (state.groups.length === 0) createGroup("Document 1");

    const firstNewPage = state.globalPages.length;
    try {
        for (const file of files) {
            if (isZip(file)) {
                await processZip(file);
            } else {
                await processPdf(file, file.name);
            }
        }
    } catch (err) {
        console.error(err);
        await showMessage("An error occurred while processing the files.");
    } finally {
        // Also after a failure: pages parsed until then stay usable
        addToGrid(state.globalPages.slice(firstNewPage));
        syncSelection();
        hideOverlay();
    }
}

// File processing
async function processZip(blob) {
    const entries = (await readZip(blob)).filter(entry => {
        const fileName = entry.name.split('/').pop();
        return !entry.dir && !entry.name.includes('__MACOSX') && !fileName.startsWith('.') && /\.pdf$/i.test(fileName);
    });

    const encrypted = entries.filter(entry => entry.encrypted);
    if (encrypted.length) {
        await showMessage(`Skipped, encrypted in the archive:\n${encrypted.map(entry => entry.name).join('\n')}`);
    }

    // One at a time: a single PDF's bytes are extracted and parsed at once, and pages keep the archive's order
    for (const entry of entries) {
        if (!entry.encrypted) await processPdf(await readEntry(entry), entry.name.split('/').pop());
    }
}

// Every document is parsed by the same pdf.js worker instead of one worker each
let pdfWorker = null;
// Rendering workers cannot be shared: pdf.js starts one per document. Past a few documents, e.g. from a large ZIP,
// the next ones render on the main thread rather than piling up workers
const MAX_RENDER_WORKERS = 4;
let renderWorkersUsed = 0;

async function processPdf(blob, fileName) {
    try {
        const pdfId = 'pdf_' + generateId();

        const objectUrl = URL.createObjectURL(blob);
        // wasm: JPEG 2000 and JBIG2 image decoders, CMYK colour conversion; fetched only when a PDF needs them
        const useRenderWorker = renderWorkersUsed < MAX_RENDER_WORKERS;
        const pdf = await pdfjsLib.getDocument({
            url: objectUrl,
            worker: pdfWorker ??= new pdfjsLib.PDFWorker(),
            disableWorkerRendering: !useRenderWorker,
            wasmUrl: '/apps/pdf-recombine/wasm/',
            iccUrl: '/apps/pdf-recombine/iccs/'
        }).promise;
        if (useRenderWorker) renderWorkersUsed++;
        URL.revokeObjectURL(objectUrl); // Release Blob URL immediately

        const totalPages = pdf.numPages;

        // The document stays open so that thumbnails can be re-rendered sharper when the grid is resized
        state.globalPdfs[pdfId] = {
            name: fileName,
            blob, // Read again only at export: the worker holds the parsed copy
            pdfDoc: pdf,
            totalPages: totalPages
        };

        const batchSize = 10;

        for (let i = 1; i <= totalPages; i += batchSize) {
            showOverlay(`Parsing Layout: ${fileName} (Pages ${i}-${Math.min(i + batchSize - 1, totalPages)}/${totalPages})...`);

            const pagePromises = [];
            for (let j = 0; j < batchSize && (i + j) <= totalPages; j++) {
                pagePromises.push(pdf.getPage(i + j));
            }
            const pages = await Promise.all(pagePromises);

            pages.forEach((page, index) => {
                const pageNum = i + index;
                const viewport = page.getViewport({ scale: 1.0 });

                // Placeholder until rendered: never drawn to, so no pixel memory is allocated
                const canvas = document.createElement('canvas');
                canvas.width = 160;
                canvas.height = Math.round(160 * viewport.height / viewport.width);
                canvas.dataset.pageId = `${pdfId}_p${pageNum}`;

                const pageState = {
                    id: canvas.dataset.pageId,
                    pdfId: pdfId,
                    pageIndex: pageNum - 1,
                    canvas: canvas,
                    selected: false,
                    groups: new Set(),
                    _pdfPage: page,
                    _baseWidth: viewport.width,
                    _baseHeight: viewport.height,
                    _renderedWidth: 0,
                    _rendering: false
                };
                state.globalPages.push(pageState);
                state.pagesById.set(pageState.id, pageState);
            });

            await new Promise(r => setTimeout(r, 0));
        }
    } catch (error) {
        console.error(`Failed to parse PDF "${fileName}":`, error);
        await showMessage(`Skipped "${fileName}": The file appears to be corrupted or is not a valid PDF.`);
    }
}

// Groups
function createGroup(name = null) {
    const id = 'g_' + generateId();
    const usedColors = state.groups.map(g => g.color);
    let color = state.groupColors.find(c => !usedColors.includes(c)) || state.groupColors[state.groups.length % state.groupColors.length];

    state.groups.push({
        id: id,
        name: name || `Document ${state.groups.length + 1}`,
        color: color
    });
    renderGroups();
}

function removePageFromGroup(page, groupId) {
    page.groups.delete(groupId);
    renderBadges(page);
    renderGroups();
}

// Rendering
const CROSS_ICON = `<svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="3" d="M6 18L18 6M6 6l12 12"></path></svg>`;

function assignToGroup(pages, group) {
    for (const page of pages) {
        page.groups.add(group.id);
        page.selected = false;
        renderBadges(page);
    }
    state.lastSelectedPage = null;
    syncSelection();
    renderGroups();
}

function renderGroups() {
    const fragment = document.createDocumentFragment();

    state.groups.forEach(group => {
        const groupPages = state.globalPages.filter(p => p.groups.has(group.id));
        const count = groupPages.length;
        const isActionable = count > 0 || state.groups.length > 1;

        // Cloned from static markup: user text only ever goes through properties, never through HTML
        const div = els.groupCardTemplate.content.firstElementChild.cloneNode(true);
        div.querySelector('.color-dot').style.backgroundColor = group.color;
        div.querySelector('.group-input').value = group.name;
        div.querySelector('.group-count').textContent = `${count} page${count === 1 ? '' : 's'}`;

        const actionBtn = div.querySelector('.btn-action-group');
        if (isActionable) {
            actionBtn.title = count > 0 ? "Clear all pages from this group" : "Delete empty group";
            actionBtn.append(count > 0 ? "Clear" : "Delete");
        } else {
            actionBtn.remove();
        }

        div.addEventListener('dragover', (e) => {
            e.preventDefault();
            if (state.draggedPages.size > 0) {
                e.dataTransfer.dropEffect = 'copy';
                div.classList.add('group-drag-over');
            }
        });

        div.addEventListener('dragleave', (e) => {
            if (!div.contains(e.relatedTarget)) {
                div.classList.remove('group-drag-over');
            }
        });

        div.addEventListener('drop', (e) => {
            e.preventDefault();
            div.classList.remove('group-drag-over');
            if (state.draggedPages.size > 0) {
                assignToGroup(state.draggedPages, group);
                state.draggedPages = new Set();
            }
        });

        // Keyboard (and click) alternative to dragging pages onto the card
        const addBtn = div.querySelector('.btn-add-selected');
        addBtn.disabled = !state.globalPages.some(p => p.selected);
        addBtn.addEventListener('click', () => {
            assignToGroup(state.globalPages.filter(p => p.selected), group);
        });

        div.querySelector('.group-input').addEventListener('change', (e) => {
            group.name = e.target.value;
            groupPages.forEach(renderBadges); // badge tooltips name the group
        });

        if (isActionable) {
            actionBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                if (count > 0) {
                    for (const page of groupPages) {
                        page.groups.delete(group.id);
                        renderBadges(page);
                    }
                } else {
                    state.groups = state.groups.filter(g => g.id !== group.id);
                }
                renderGroups();
            });
        }

        fragment.appendChild(div);
    });

    containers.groups.replaceChildren(fragment);
}

// Grid: one element per page, built once. Interactions update only what they change, and the grid itself carries
// the event listeners instead of every thumbnail.
function createThumbnail(page) {
    const el = document.createElement('div');
    el.className = 'thumbnail-container';
    el.draggable = true;
    el.dataset.pageId = page.id;
    el.role = 'option';
    el.tabIndex = -1; // Roving focus: only the active page is in the tab order
    el.ariaSelected = 'false';
    el.ariaLabel = `${state.globalPdfs[page.pdfId].name}, page ${page.pageIndex + 1}`;
    // Gives off-screen thumbnails, skipped by content-visibility, their real height
    el.style.aspectRatio = `${page._baseWidth} / ${page._baseHeight}`;

    page.canvas.className = 'thumbnail-canvas';

    const pgNum = document.createElement('div');
    pgNum.className = 'page-number';
    pgNum.textContent = `Pg ${page.pageIndex + 1}`;

    page._badges = document.createElement('div');
    page._badges.className = 'badge-container';

    el.append(page.canvas, pgNum, page._badges);
    page.el = el;
    pageRenderObserver.observe(page.canvas);
    return el;
}

function addToGrid(pages) {
    const fragment = document.createDocumentFragment();
    pages.forEach(page => fragment.appendChild(createThumbnail(page)));
    containers.grid.appendChild(fragment);
    if (!state.activePage && state.globalPages.length) setActivePage(state.globalPages[0]);
}

function setActivePage(page, { focus = false } = {}) {
    if (state.activePage) state.activePage.el.tabIndex = -1;
    state.activePage = page;
    page.el.tabIndex = 0;
    if (focus) page.el.focus();
}

function renderBadges(page) {
    page._badges.replaceChildren(...[...page.groups].flatMap(groupId => {
        const group = state.groups.find(g => g.id === groupId);
        if (!group) return [];
        const badge = document.createElement('div');
        badge.className = 'group-badge';
        badge.dataset.groupId = group.id;
        badge.style.backgroundColor = group.color;
        badge.title = `Remove from ${group.name}`;
        badge.innerHTML = CROSS_ICON;
        return [badge];
    }));
}

// Selection lives in page state; this mirrors it onto the grid and the status line
function syncSelection() {
    let count = 0;
    for (const page of state.globalPages) {
        page.el.classList.toggle('selected', page.selected);
        page.el.ariaSelected = String(page.selected);
        if (page.selected) count++;
    }
    els.selectionStatus.textContent = `${count} page${count === 1 ? '' : 's'} selected`;
    containers.groups.querySelectorAll('.btn-add-selected').forEach(btn => btn.disabled = count === 0);
}

const pageFromEvent = e => state.pagesById.get(e.target.closest?.('.thumbnail-container')?.dataset.pageId);
const DROP_MARKERS = ['drag-over-before', 'drag-over-after'];

// Interaction
containers.grid.addEventListener('click', (e) => {
    const page = pageFromEvent(e);
    if (!page) return;
    const badge = e.target.closest('.group-badge');
    if (badge) {
        removePageFromGroup(page, badge.dataset.groupId);
        return;
    }

    if (e.shiftKey && state.lastSelectedPage) {
        const a = state.globalPages.indexOf(state.lastSelectedPage);
        const b = state.globalPages.indexOf(page);
        for (let i = Math.min(a, b); i <= Math.max(a, b); i++) {
            state.globalPages[i].selected = true;
        }
    } else if (e.ctrlKey || e.metaKey) {
        page.selected = !page.selected;
        state.lastSelectedPage = page;
    } else {
        const wasSelected = page.selected;
        state.globalPages.forEach(p => p.selected = false);
        page.selected = !wasSelected;
        state.lastSelectedPage = page;
    }
    setActivePage(page);
    syncSelection();
});

// Listbox keyboard model: arrows move, Shift+arrows extend the selection, Space toggles, Ctrl+A selects all
containers.grid.addEventListener('keydown', (e) => {
    const page = pageFromEvent(e);
    if (!page) return;
    const index = state.globalPages.indexOf(page);
    const columns = Number(els.gridSize.value);
    const moves = {
        ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns,
        Home: -index, End: state.globalPages.length - 1 - index
    };

    if (e.key in moves) {
        e.preventDefault();
        const target = state.globalPages[Math.max(0, Math.min(state.globalPages.length - 1, index + moves[e.key]))];
        if (e.shiftKey) {
            const anchor = state.lastSelectedPage ?? page;
            if (!state.lastSelectedPage) state.lastSelectedPage = page;
            const a = state.globalPages.indexOf(anchor), b = state.globalPages.indexOf(target);
            state.globalPages.forEach((p, i) => p.selected = i >= Math.min(a, b) && i <= Math.max(a, b));
            syncSelection();
        }
        setActivePage(target, { focus: true });
    } else if (e.key === ' ') {
        e.preventDefault();
        page.selected = !page.selected;
        state.lastSelectedPage = page;
        syncSelection();
    } else if (e.key === 'a' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        state.globalPages.forEach(p => p.selected = true);
        syncSelection();
    } else if (e.key === 'Escape') {
        state.globalPages.forEach(p => p.selected = false);
        state.lastSelectedPage = null;
        syncSelection();
    }
});

containers.grid.addEventListener('dragstart', (e) => {
    const page = pageFromEvent(e);
    if (!page) return;
    if (!page.selected) {
        state.globalPages.forEach(p => p.selected = false);
        page.selected = true;
        syncSelection();
    }

    // In grid order, which the drop keeps
    state.draggedPages = new Set(state.globalPages.filter(p => p.selected));

    e.dataTransfer.effectAllowed = 'copyMove';
    e.dataTransfer.setData('text/plain', [...state.draggedPages].map(p => p.id).join(','));

    setTimeout(() => {
        state.draggedPages.forEach(p => p.el.classList.add('is-dragging'));
    }, 0);
});

containers.grid.addEventListener('dragover', (e) => {
    const page = pageFromEvent(e);
    if (!page) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';

    if (state.draggedPages.size === 0 || state.draggedPages.has(page)) return;

    const rect = page.el.getBoundingClientRect();
    const after = e.clientX >= rect.left + rect.width / 2;
    page.el.classList.toggle('drag-over-before', !after);
    page.el.classList.toggle('drag-over-after', after);
});

containers.grid.addEventListener('dragleave', (e) => {
    const el = e.target.closest?.('.thumbnail-container');
    if (el && !el.contains(e.relatedTarget)) el.classList.remove(...DROP_MARKERS);
});

containers.grid.addEventListener('drop', (e) => {
    const target = pageFromEvent(e);
    if (!target) return;
    e.preventDefault();
    const isAfter = target.el.classList.contains('drag-over-after');
    target.el.classList.remove(...DROP_MARKERS);

    const dragged = state.draggedPages;
    if (dragged.size === 0 || dragged.has(target)) return;

    const remainingPages = state.globalPages.filter(p => !dragged.has(p));
    const insertAt = remainingPages.indexOf(target) + (isAfter ? 1 : 0);
    remainingPages.splice(insertAt, 0, ...dragged);
    state.globalPages = remainingPages;
    state.draggedPages = new Set();

    // Move only the dragged elements, in front of the first page that follows them
    const anchor = state.globalPages[insertAt + dragged.size]?.el ?? null;
    for (const page of dragged) containers.grid.insertBefore(page.el, anchor);
});

containers.grid.addEventListener('dragend', () => {
    containers.grid.querySelectorAll('.is-dragging, .drag-over-before, .drag-over-after')
        .forEach(el => el.classList.remove('is-dragging', ...DROP_MARKERS));
    containers.groups.querySelectorAll('.group-drag-over')
        .forEach(el => el.classList.remove('group-drag-over'));
    state.draggedPages = new Set();
});

// Export
async function exportDocuments() {
    showOverlay("Generating PDFs and Archive...");
    try {
        const files = [];
        const bytesCache = new Map();
        const sourceBytes = async pdfId => {
            if (!bytesCache.has(pdfId)) bytesCache.set(pdfId, new Uint8Array(await state.globalPdfs[pdfId].blob.arrayBuffer()));
            return bytesCache.get(pdfId);
        };

        for (const group of state.groups) {
            const groupPages = state.globalPages.filter(p => p.groups.has(group.id));
            if (groupPages.length === 0) continue;

            // extractPages takes each source document's pages in ascending order, with the output position of each
            const bySource = new Map();
            groupPages.forEach((page, position) => {
                if (!bySource.has(page.pdfId)) bySource.set(page.pdfId, []);
                bySource.get(page.pdfId).push([page.pageIndex, position]);
            });

            // The first source is the document extractPages is called on; the others are passed as bytes
            const [primaryId] = bySource.keys();
            const pageInfos = [];
            for (const [pdfId, pages] of bySource) {
                pages.sort((a, b) => a[0] - b[0]);
                pageInfos.push({
                    document: pdfId === primaryId ? null : await sourceBytes(pdfId),
                    includePages: pages.map(([pageIndex]) => pageIndex),
                    pageIndices: pages.map(([, position]) => position)
                });
            }
            const pdfBytes = await state.globalPdfs[primaryId].pdfDoc.extractPages(pageInfos);
            const safeName = group.name.replace(/[^a-z0-9]/gi, '_').toLowerCase() || `document_${files.length + 1}`;
            files.push({ name: `${safeName}.pdf`, data: pdfBytes });
        }

        if (files.length === 0) {
            await showMessage("No pages have been assigned to any groups. Please assign pages to a group before exporting.");
            return;
        }

        showOverlay("Zipping files...");
        download(createZip(files), 'Recombined.zip');

    } catch (err) {
        console.error(err);
        await showMessage("An error occurred during export. See console for details.");
    } finally {
        hideOverlay();
    }
}

// Utilities
// The overlay is a modal dialog: the page behind it is inert, keyboard included, while files are processed
let overlayBusy = false;
function showOverlay(text) {
    views.overlayText.textContent = text;
    overlayBusy = true;
    if (!views.overlay.open) views.overlay.showModal();
}

function hideOverlay() {
    overlayBusy = false;
    views.overlay.close();
}

views.overlay.addEventListener('cancel', (e) => e.preventDefault());
// Browsers let repeated Escape presses close a modal dialog regardless: reopen it while work is in progress
views.overlay.addEventListener('close', () => {
    if (overlayBusy && !views.overlay.open) views.overlay.showModal();
});

// alert() and confirm() replacements. Resolves to true for OK, false for Cancel or Escape.
function showDialog(text, { cancellable = false } = {}) {
    const dialog = views.messageDialog;
    views.messageText.textContent = text;
    views.messageCancel.hidden = !cancellable;
    dialog.returnValue = '';
    dialog.showModal();
    // Confirmations guard destructive actions: Enter right away must not confirm them
    if (cancellable) views.messageCancel.focus();
    return new Promise(resolve => {
        dialog.addEventListener('close', () => resolve(dialog.returnValue === 'ok'), { once: true });
    });
}
const showMessage = text => showDialog(text);
const confirmDialog = text => showDialog(text, { cancellable: true });

function download(blob, fileName) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = fileName;
    link.click();
    // Revoking at once can cancel the download in some browsers
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

function debounce(func, wait) {
    let timeout;
    return function (...args) {
        clearTimeout(timeout);
        timeout = setTimeout(() => func.apply(this, args), wait);
    };
}

els.addGroupBtn.addEventListener('click', () => createGroup());
els.exportBtn.addEventListener('click', exportDocuments);

// Larger thumbnails: let the queue re-render the visible ones sharper, once the slider settles
const resharpenThumbnails = debounce(() => {
    state.globalPages.forEach(p => pageRenderObserver.observe(p.canvas));
}, 300);

els.gridSize.addEventListener('input', (e) => {
    containers.grid.style.setProperty('--columns', e.target.value);
    resharpenThumbnails();
});

views.resetBtn.addEventListener('click', async () => {
    if (await confirmDialog('Are you sure you want to reset the workspace? All current data will be lost.')) {
        resetting = true;
        location.reload();
    }
});

// Warns before closing or reloading the tab once work would be lost; Reset already asked
let resetting = false;
window.addEventListener('beforeunload', (e) => {
    if (resetting || !state.globalPages.some(p => p.groups.size > 0)) return;
    e.preventDefault();
    e.returnValue = true; // Chrome and Edge before 119
});

// A file dropped outside the drop zone would make the browser open it, leaving the page and losing the workspace
document.addEventListener('dragover', (e) => {
    if (e.defaultPrevented || !e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'none';
});
document.addEventListener('drop', (e) => e.preventDefault());