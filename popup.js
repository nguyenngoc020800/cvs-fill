const $ = (s) => document.querySelector(s);

let rows = [];
let headers = [];

function ensurePreview() {
  let p = document.getElementById('csvPreview');
  if (!p) {
    p = document.createElement('div');
    p.id = 'csvPreview';
    p.style.maxHeight = '300px';
    p.style.overflow = 'auto';
    p.style.marginTop = '10px';
    document.body.appendChild(p);
  }
  return p;
}

function renderTable(headers, rows) {
  const p = ensurePreview();
  if (!rows || rows.length === 0) {
    p.innerHTML = '<div>Không có dữ liệu</div>';
    return;
  }

  const table = document.createElement('table');
  table.style.width = '100%';
  table.style.borderCollapse = 'collapse';

  const thead = document.createElement('tr');
  headers.forEach(h => {
    const th = document.createElement('th');
    th.textContent = h;
    th.style.border = '1px solid #ddd';
    th.style.padding = '6px';
    th.style.textAlign = 'left';
    thead.appendChild(th);
  });
  table.appendChild(thead);

  rows.forEach(row => {
    const tr = document.createElement('tr');
    headers.forEach(h => {
      const td = document.createElement('td');
      td.textContent = row[h] ?? '';
      td.style.border = '1px solid #eee';
      td.style.padding = '6px';
      tr.appendChild(td);
    });
    table.appendChild(tr);
  });

  p.innerHTML = '';
  p.appendChild(table);
}

document.addEventListener('DOMContentLoaded', () => {
  const fileInput = $('#csvFile');
  if (!fileInput) return;

  async function readFileAsText(file) {
    const ab = await file.arrayBuffer();
    const view = new Uint8Array(ab, 0, 4);

    // BOM checks
    if (view[0] === 0xFF && view[1] === 0xFE) return new TextDecoder('utf-16le').decode(ab);
    if (view[0] === 0xFE && view[1] === 0xFF) return new TextDecoder('utf-16be').decode(ab);
    if (view[0] === 0xEF && view[1] === 0xBB && view[2] === 0xBF) return new TextDecoder('utf-8').decode(ab);

    // Thử nhiều TextDecoder (bao gồm EUC-JP / Shift-JIS)
    const candidates = ['utf-8', 'euc-jp', 'shift_jis', 'shift-jis', 'iso-2022-jp', 'windows-1252', 'iso-8859-1'];
    for (const enc of candidates) {
      try {
        const txt = new TextDecoder(enc).decode(ab);
        if (!txt.includes('\uFFFD')) return txt; // không có replacement char → hợp lệ
      } catch (e) {}
    }

    // Hết cách: trả về utf-8 (best-effort)
    return new TextDecoder('utf-8').decode(ab);
  }

  function detectDelimiter(text) {
    const firstLine = (text.split(/\r\n|\n/)[0] || '');
    const counts = {
      comma: (firstLine.match(/,/g) || []).length,
      tab: (firstLine.match(/\t/g) || []).length,
      semi: (firstLine.match(/;/g) || []).length
    };
    if (counts.tab > counts.comma && counts.tab > counts.semi) return '\t';
    if (counts.semi > counts.comma) return ';';
    return ','; // mặc định
  }

  fileInput.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await readFileAsText(file);
      const delimiter = detectDelimiter(text);
      Papa.parse(text, {
        header: true,
        delimiter,
        skipEmptyLines: true,
        complete: (res) => {
          rows = res.data;
          headers = res.meta.fields || [];
          renderTable(headers, rows);
        },
        error: (err) => {
          const p = ensurePreview();
          p.textContent = 'CSV error: ' + err.message;
        }
      });
    } catch (err) {
      const p = ensurePreview();
      p.textContent = "Can't read file: " + (err.message || err);
    }
  });
});

let mappingRows = [];
let mappingHeaders = [];

async function getCurrentDomainKey() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const url = new URL(tab.url || "https://example.com");
  return `mapping:${url.origin}`; // lưu mapping theo origin
}

async function loadMapping() {
  const key = await getCurrentDomainKey();
  const obj = await chrome.storage.local.get(key);
  $("#mapping").value = obj[key] || "";
}

async function saveMapping() {
  const key = await getCurrentDomainKey();
  const val = $("#mapping").value;
  await chrome.storage.local.set({ [key]: val });
  log("Đã lưu mapping cho domain hiện tại.");
}

function parsePairs(text) {
  // "col=selector" mỗi dòng → { col: selector }
  const map = {};
  text.split("\n").map(s => s.trim()).filter(Boolean).forEach(line => {
    const idx = line.indexOf("=");
    if (idx > 0) {
      const col = line.slice(0, idx).trim();
      const sel = line.slice(idx + 1).trim();
      map[col] = sel;
    }
  });
  return map;
}

$("#fill").addEventListener("click", async () => {
  const i = Number($("#rowIndex").value) || 0;
  if (!rows[i]) return log("Dòng không tồn tại.");
  const key = await getCurrentDomainKey();
  const stored = await chrome.storage.local.get(key);
  const mappingText = stored[key] || $("#mapping").value || "";
  const mapping = parsePairs(mappingText);

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return log("Không tìm thấy tab active.");

  try {
    // inject content script nếu chưa có
    await chrome.tabs.sendMessage(tab.id, { ping: true });
  } catch {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["contentScript.js"] });
  }

  const payload = { type: "CSV_FILL", row: rows[i], mapping, headers };
  const res = await chrome.tabs.sendMessage(tab.id, payload);
  log("Kết quả fill:\n" + JSON.stringify(res, null, 2));
});

window.addEventListener("DOMContentLoaded", loadMapping);
