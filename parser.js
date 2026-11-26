(function (root) {
  'use strict';
  const textEncoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
  const textDecoder = typeof TextDecoder !== 'undefined' ? new TextDecoder('utf-8', { fatal: false }) : null;

  function unwrap(value) {
    if (Array.isArray(value)) return value.length === 1 ? unwrap(value[0]) : value.map(unwrap);
    if (value && typeof value === 'object') return value;
    if (typeof value !== 'string') return value;
    let s = value.trim();
    if (!s) return s;
    if (s.startsWith('a[')) {
      try { return unwrap(JSON.parse(s.slice(1))); } catch (_) {
        // Some loggers emit a Socket.IO-like prefix around an otherwise JSON array.
        const first = s.indexOf('[', 1), last = s.lastIndexOf(']');
        if (first >= 0 && last > first) {
          try { return unwrap(JSON.parse(s.slice(first, last + 1))); } catch (_) {}
        }
      }
    }
    if ((s.startsWith('[') && s.endsWith(']')) || (s.startsWith('"') && s.endsWith('"'))) {
      try { return unwrap(JSON.parse(s)); } catch (_) {}
    }
    return s;
  }

  function parseStomp(frame) {
    const original = typeof frame === 'string' ? frame : String(frame ?? '');
    const normalized = original.replace(/^\uFEFF/, '').replace(/^\s+/, '');
    const firstLineEnd = normalized.search(/\r?\n/);
    if (firstLineEnd < 0) return { ok: false, error: '未找到 STOMP 命令行', command: '', headers: [], bodyRaw: normalized, raw: original };
    const command = normalized.slice(0, firstLineEnd).trim();
    const restStart = firstLineEnd + (normalized[firstLineEnd] === '\r' ? 2 : 1);
    const separator = normalized.indexOf('\n\n', firstLineEnd);
    const crlfSeparator = normalized.indexOf('\r\n\r\n', firstLineEnd);
    let sep = separator, sepLen = 2;
    if (crlfSeparator >= 0 && (sep < 0 || crlfSeparator < sep)) { sep = crlfSeparator; sepLen = 4; }
    if (sep < 0) return { ok: false, error: '未找到 Header 与 Body 之间的空行', command, headers: [], bodyRaw: normalized.slice(restStart), raw: original };
    const headerText = normalized.slice(restStart, sep).replace(/\r/g, '');
    const headers = [];
    for (const line of headerText.split('\n')) {
      if (!line) continue;
      const colon = line.indexOf(':');
      if (colon < 0) headers.push({ key: line.trim(), value: '', malformed: true });
      else headers.push({ key: line.slice(0, colon).trim(), value: line.slice(colon + 1).trim(), malformed: false });
    }
    const getHeader = name => {
      const found = headers.find(h => h.key.toLowerCase() === name.toLowerCase());
      return found ? found.value : undefined;
    };
    const bodyStart = sep + sepLen;
    let bodyRaw;
    const contentLength = Number(getHeader('content-length'));
    if (Number.isFinite(contentLength) && contentLength >= 0 && textEncoder) {
      const bytes = textEncoder.encode(normalized.slice(bodyStart));
      const bounded = bytes.slice(0, contentLength);
      bodyRaw = textDecoder ? textDecoder.decode(bounded) : normalized.slice(bodyStart, bodyStart + contentLength);
    } else {
      bodyRaw = normalized.slice(bodyStart);
      const nul = bodyRaw.indexOf('\u0000');
      if (nul >= 0) bodyRaw = bodyRaw.slice(0, nul);
    }
    bodyRaw = bodyRaw.replace(/\u0000+$/, '');
    let body = bodyRaw, bodyType = 'text', jsonError = null;
    const contentType = getHeader('content-type') || '';
    if (/json/i.test(contentType) || /^[\s]*[\[{]/.test(bodyRaw)) {
      try { body = JSON.parse(bodyRaw); bodyType = 'json'; }
      catch (e) { jsonError = e.message; }
    }
    return { ok: true, command, headers, headerMap: headers.reduce((o, h) => { (o[h.key] ||= []).push(h.value); return o; }, {}), bodyRaw, body, bodyType, jsonError, destination: getHeader('destination') || '', contentType, raw: original };
  }

  function analyze(input) {
    const unwrapped = unwrap(input);
    const raw = typeof unwrapped === 'string' ? unwrapped : JSON.stringify(unwrapped, null, 2);
    const trimmed = String(raw ?? '').trim();
    const looksStomp = /^(MESSAGE|CONNECTED|CONNECT|STOMP|SEND|SUBSCRIBE|UNSUBSCRIBE|DISCONNECT|ACK|NACK|BEGIN|COMMIT|ABORT|RECEIPT|ERROR)\r?\n/.test(trimmed);
    if (looksStomp) return { format: 'STOMP', parsed: parseStomp(trimmed), raw: String(input ?? '') };
    try { return { format: 'JSON', parsed: JSON.parse(trimmed), raw: String(input ?? '') }; }
    catch (_) { return { format: 'TEXT', parsed: trimmed, raw: String(input ?? '') }; }
  }

  const api = { unwrap, parseStomp, analyze };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.WSIParser = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
