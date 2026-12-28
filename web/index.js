// AION #EXT Web/Desktop implementation: aion/csv@1.0.0
// RFC 4180 CSV parser/serializer with UTF-8 BOM handling, Windows-1252 fallback,
// delimiter auto-detection (comma, semicolon, tab), and formula-injection protection.

const UTF8_BOM = '\uFEFF';
const PLAIN_NUMBER_RE = /^[+-]?\d+(\.\d+)?$/;

function stripBom(text) {
  return text.startsWith(UTF8_BOM) ? text.slice(1) : text;
}

function normalizeHeader(raw) {
  return String(raw ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\s\-]+/g, '_');
}

function detectDelimiter(text) {
  const sample = stripBom(String(text ?? '')).split(/\r?\n/, 10);
  const candidates = [',', ';', '\t'];
  let best = ',';
  let bestScore = -1;
  for (const delim of candidates) {
    let counts = [];
    for (const line of sample) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      let inQuotes = false;
      let fields = 1;
      for (let i = 0; i < trimmed.length; i++) {
        const ch = trimmed[i];
        if (ch === '"') {
          if (inQuotes && trimmed[i + 1] === '"') i++;
          else inQuotes = !inQuotes;
        } else if (ch === delim && !inQuotes) {
          fields++;
        }
      }
      counts.push(fields);
    }
    if (!counts.length || counts[0] <= 1) continue;
    const consistent = counts.every((c) => c === counts[0]) ? 100 : 0;
    const score = consistent + counts[0];
    if (score > bestScore) {
      bestScore = score;
      best = delim;
    }
  }
  return best;
}

function parseMatrix(text, delimiter) {
  const src = stripBom(String(text ?? ''));
  if (!src.length) return [];
  const delim = delimiter && String(delimiter).length > 0 ? String(delimiter)[0] : detectDelimiter(src);
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      if (field.length === 0) {
        inQuotes = true;
      } else {
        field += ch;
      }
    } else if (ch === delim) {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (src[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
    } else if (ch === '\n') {
      row.push(field);
      field = '';
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }

  if (inQuotes) {
    throw new Error('parse_error: Unterminated quoted field in CSV');
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    if (row.some((cell) => cell.length > 0)) rows.push(row);
  }
  return rows;
}

function toUint8Array(raw) {
  if (raw instanceof Uint8Array) return raw;
  if (raw instanceof ArrayBuffer) return new Uint8Array(raw);
  if (ArrayBuffer.isView(raw)) return new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
  if (Array.isArray(raw)) return new Uint8Array(raw);
  if (raw && typeof raw === 'object' && raw.bytes !== undefined) return toUint8Array(raw.bytes);
  if (typeof raw === 'string') {
    if (raw.startsWith('data:')) {
      const idx = raw.indexOf(',');
      const b64 = idx >= 0 ? raw.slice(idx + 1) : '';
      const bin = atob(b64);
      const u8 = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      return u8;
    }
    return new TextEncoder().encode(raw);
  }
  return new Uint8Array(0);
}

function decodeCsvBytes(raw) {
  if (typeof raw === 'string' && !raw.startsWith('data:')) {
    return stripBom(raw);
  }
  const u8 = toUint8Array(raw);
  try {
    return stripBom(new TextDecoder('utf-8', { fatal: true }).decode(u8));
  } catch (_) {
    try {
      return stripBom(new TextDecoder('windows-1252').decode(u8));
    } catch (e) {
      throw new Error('encoding_error: Unable to decode CSV bytes: ' + (e?.message || String(e)));
    }
  }
}

function sanitizeFormulaCell(value) {
  const s = value === null || value === undefined ? '' : String(value);
  if (!s.length) return '';
  const first = s[0];
  if ((first === '=' || first === '+' || first === '-' || first === '@' || first === '\t' || first === '\r') && !PLAIN_NUMBER_RE.test(s.trim())) {
    return "'" + s;
  }
  return s;
}

function escapeCell(value, delim) {
  const safe = sanitizeFormulaCell(value);
  if (safe.includes('"') || safe.includes('\n') || safe.includes('\r') || safe.includes(delim)) {
    return '"' + safe.replace(/"/g, '""') + '"';
  }
  return safe;
}

function matrixToObjects(matrix, shouldNormalize) {
  if (!matrix.length) return { headers: [], rows: [] };
  const rawHeaders = matrix[0];
  const headers = rawHeaders.map((h) => (shouldNormalize ? normalizeHeader(h) : String(h ?? '').trim()));
  const rows = [];
  for (let i = 1; i < matrix.length; i++) {
    const line = matrix[i];
    const obj = {};
    for (let c = 0; c < headers.length; c++) {
      const key = headers[c] || `col_${c + 1}`;
      obj[key] = line[c] !== undefined ? String(line[c]).trim() : '';
    }
    rows.push(obj);
  }
  return { headers, rows };
}

export function parse(text, delimiter, normalize_headers) {
  const doNorm = normalize_headers === undefined || normalize_headers === null ? true : Boolean(normalize_headers);
  const src = stripBom(String(text ?? ''));
  const delim = delimiter && String(delimiter).length > 0 ? String(delimiter)[0] : detectDelimiter(src);
  const matrix = parseMatrix(src, delim);
  return matrixToObjects(matrix, doNorm).rows;
}

export function parse_bytes(data, delimiter, normalize_headers) {
  const text = decodeCsvBytes(data);
  return parse(text, delimiter, normalize_headers);
}

export function stringify(rows, headers, delimiter, include_bom) {
  const list = Array.isArray(rows) ? rows : [];
  const delim = delimiter && String(delimiter).length > 0 ? String(delimiter)[0] : ',';
  const withBom = include_bom === undefined || include_bom === null ? true : Boolean(include_bom);
  let cols = Array.isArray(headers) && headers.length > 0 ? headers.map((h) => String(h)) : [];
  if (!cols.length && list.length > 0 && list[0] && typeof list[0] === 'object') {
    cols = Object.keys(list[0]);
  }
  const lines = [];
  if (cols.length > 0) {
    lines.push(cols.map((h) => escapeCell(h, delim)).join(delim));
  }
  for (const row of list) {
    if (Array.isArray(row)) {
      lines.push(row.map((v) => escapeCell(v, delim)).join(delim));
    } else if (row && typeof row === 'object') {
      lines.push(cols.map((k) => escapeCell(row[k], delim)).join(delim));
    }
  }
  return (withBom ? UTF8_BOM : '') + lines.join('\r\n');
}

export function validate_headers(text, required, delimiter) {
  const src = stripBom(String(text ?? ''));
  const delim = delimiter && String(delimiter).length > 0 ? String(delimiter)[0] : detectDelimiter(src);
  const matrix = parseMatrix(src, delim);
  const found = matrix.length > 0 ? matrix[0].map((h) => normalizeHeader(h)) : [];
  const req = Array.isArray(required) ? required.map((h) => normalizeHeader(h)) : [];
  const missing = req.filter((h) => !found.includes(h));
  return {
    ok: missing.length === 0,
    missing,
    found,
    delimiter: delim,
  };
}

export function template(headers, sample_row, delimiter) {
  const delim = delimiter && String(delimiter).length > 0 ? String(delimiter)[0] : ',';
  const cols = Array.isArray(headers) ? headers.map((h) => String(h)) : [];
  const lines = [cols.map((h) => escapeCell(h, delim)).join(delim)];
  if (Array.isArray(sample_row) && sample_row.length > 0) {
    lines.push(sample_row.map((v) => escapeCell(v, delim)).join(delim));
  }
  return UTF8_BOM + lines.join('\r\n');
}

export async function pick_and_parse(accept, delimiter, normalize_headers) {
  const doNorm = normalize_headers === undefined || normalize_headers === null ? true : Boolean(normalize_headers);
  if (typeof document === 'undefined') {
    throw new Error('picker_error: File picker requires browser or WebView environment');
  }
  const file = await new Promise((resolve) => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = accept && String(accept).length > 0 ? String(accept) : '.csv,text/csv';
    inp.style.display = 'none';
    let settled = false;
    const finish = (f) => {
      if (settled) return;
      settled = true;
      try { inp.remove(); } catch (_) {}
      resolve(f || null);
    };
    inp.onchange = () => finish(inp.files && inp.files[0] ? inp.files[0] : null);
    inp.addEventListener('cancel', () => finish(null));
    document.body.appendChild(inp);
    inp.click();
    window.addEventListener('focus', () => setTimeout(() => { if (!settled && (!inp.files || !inp.files.length)) finish(null); }, 400), { once: true });
  });

  if (!file) {
    return {
      cancelled: true,
      name: '',
      size: 0,
      delimiter: ',',
      headers: [],
      rows: [],
      row_count: 0,
    };
  }

  const buf = await file.arrayBuffer();
  const text = decodeCsvBytes(new Uint8Array(buf));
  const delim = delimiter && String(delimiter).length > 0 ? String(delimiter)[0] : detectDelimiter(text);
  const matrix = parseMatrix(text, delim);
  const parsed = matrixToObjects(matrix, doNorm);
  return {
    cancelled: false,
    name: String(file.name || 'import.csv'),
    size: Number(file.size || buf.byteLength || 0),
    delimiter: delim,
    headers: parsed.headers,
    rows: parsed.rows,
    row_count: parsed.rows.length,
  };
}

export function download(filename, rows, headers, delimiter) {
  if (typeof document === 'undefined' || typeof Blob === 'undefined') {
    throw new Error('download_error: Download requires browser or WebView environment');
  }
  const content = stringify(rows, headers, delimiter, true);
  const fname = filename && String(filename).trim().length > 0 ? String(filename).trim() : 'export.csv';
  if (typeof window !== 'undefined' && window.ipc && typeof window.ipc.postMessage === 'function') {
    window.ipc.postMessage(JSON.stringify({
      aion_download: true,
      name: fname,
      mime: 'text/csv;charset=utf-8;',
      text: content,
    }));
    return true;
  }
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fname;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    try {
      URL.revokeObjectURL(url);
      a.remove();
    } catch (_) {}
  }, 1500);
  return true;
}
