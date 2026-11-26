'use strict';
const $ = id => document.getElementById(id);
let allMessages = [], allEvents = [], selectedId = null, paused = false, totalReceived = 0, currentItem = null, currentAnalysis = null;
const socketIds = new Set();

function escapeText(v) { return String(v ?? ''); }
function timeOf(ts) { return new Date(ts).toLocaleTimeString('zh-CN', { hour12: false }); }
function dateOf(ts) { return new Date(ts).toLocaleString('zh-CN', { hour12: false }); }
function notify(text) { const el = $('toast'); el.textContent = text; el.classList.add('show'); setTimeout(() => el.classList.remove('show'), 1800); }
function typeOf(item) { return WSIParser.analyze(item.raw).format; }
function directionOf(item) { return item.direction === 'out' ? 'out' : 'in'; }
function directionLabel(item) { return directionOf(item) === 'out' ? '↑ 发送' : '↓ 接收'; }
function previewOf(item) {
  const a = WSIParser.analyze(item.raw);
  if (a.format === 'STOMP') return a.parsed.destination || a.parsed.command || 'STOMP frame';
  if (a.format === 'JSON') return a.parsed?.topic || a.parsed?.type || 'JSON payload';
  return String(item.raw).replace(/\s+/g, ' ').slice(0, 90);
}
function renderList() {
  const q = $('searchInput').value.trim().toLowerCase(), type = $('typeFilter').value, direction = $('directionFilter').value;
  let items = allMessages.filter(item => {
    const fmt = typeOf(item);
    if (type !== 'all' && fmt !== type) return false;
    if (direction !== 'all' && directionOf(item) !== direction) return false;
    if (!q) return true;
    return [item.raw, item.socketUrl, item.pageUrl, previewOf(item), fmt, directionLabel(item)].join(' ').toLowerCase().includes(q);
  });
  if ($('sortFilter').value === 'old') items = items.slice().reverse();
  $('messageCount').textContent = items.length;
  const ins = allMessages.filter(x => directionOf(x) === 'in').length;
  $('listFootText').textContent = `${items.length} 条匹配 / 接收 ${ins} · 发送 ${allMessages.length - ins}`;
  const list = $('messageList'); list.replaceChildren();
  if (!items.length) { const empty = document.createElement('div'); empty.className = 'empty'; empty.textContent = allMessages.length ? '没有符合条件的消息' : '等待 WebSocket 消息…'; const small = document.createElement('small'); small.textContent = allMessages.length ? '尝试修改搜索词或筛选条件' : '请刷新业务页面并触发业务操作'; empty.append(small); list.append(empty); return; }
  for (const item of items) {
    const fmt = typeOf(item), dir = directionOf(item);
    const button = document.createElement('button'); button.className = 'message-item dir-item-' + dir + (item.id === selectedId ? ' active' : '');
    const top = document.createElement('span'); top.className = 'message-top';
    const dirEl = document.createElement('span'); dirEl.className = 'direction-badge dir-' + dir; dirEl.textContent = directionLabel(item);
    const typ = document.createElement('span'); typ.className = 'message-type type-' + fmt.toLowerCase(); typ.textContent = fmt;
    const tm = document.createElement('span'); tm.className = 'message-time'; tm.textContent = timeOf(item.at);
    const topLeft = document.createElement('span'); topLeft.className = 'message-top-left'; topLeft.append(dirEl, typ);
    top.append(topLeft, tm);
    const url = document.createElement('span'); url.className = 'message-url'; url.textContent = item.socketUrl || item.pageUrl || '未知连接'; url.title = url.textContent;
    const preview = document.createElement('span'); preview.className = 'message-preview'; preview.textContent = previewOf(item); preview.title = preview.textContent;
    button.append(top, url, preview); button.addEventListener('click', () => selectMessage(item.id)); list.append(button);
  }
}
function selectMessage(id) { selectedId = id; currentItem = allMessages.find(x => x.id === id) || null; renderList(); renderDetail(); }
function addChip(parent, label, value, cls='') { const el = document.createElement('span'); el.className = 'summary-chip ' + cls; const b = document.createElement('b'); b.textContent = label + ': '; el.append(b, document.createTextNode(String(value))); parent.append(el); }
function escHtml(value) { return String(value).replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch])); }
function highlightJSON(value) {
  const source = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
  const token = /("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;
  let out = '', last = 0, match;
  while ((match = token.exec(source))) {
    out += escHtml(source.slice(last, match.index));
    if (match[1]) out += `<span class="json-string">${escHtml(match[1])}</span>${match[2] ? '<span class="json-punc">:</span>' : ''}`;
    else if (match[3]) out += `<span class="json-${match[3] === 'null' ? 'null' : 'boolean'}">${match[3]}</span>`;
    else out += `<span class="json-number">${match[0]}</span>`;
    last = token.lastIndex;
  }
  return out + escHtml(source.slice(last));
}
function appendInfoCard(parent, label, value, kind='') {
  const card=document.createElement('div'); card.className='info-card ' + kind;
  card.dataset.copy=String(value ?? ''); card.title='点击复制：' + label;
  const k=document.createElement('span'); k.className='info-label'; k.textContent=label;
  const v=document.createElement('strong'); v.className='info-value '+kind; v.textContent=String(value ?? '—'); v.title=v.textContent;
  card.append(k,v); parent.append(card);
}
function setSectionCollapsed(id, collapsed) {
  const el=$(id); if(!el)return;
  el.classList.toggle('collapsed',collapsed);
  const btn=document.querySelector('.section-toggle[data-section="'+id+'"]');
  if(btn){btn.textContent=collapsed?'▸':'▾';btn.setAttribute('aria-expanded',String(!collapsed));}
  if(id==='headerOverview' && !el.classList.contains('hidden')) $('sectionResizer').classList.toggle('hidden',collapsed);
  try{localStorage.setItem('wsi-collapsed-'+id,collapsed?'1':'0')}catch(_){}
}
function renderHeaderOverview(headers, command) {
  const root=$('headerOverview'); root.replaceChildren();
  if (!headers?.length && !command) { root.classList.add('hidden'); $('sectionResizer').classList.add('hidden'); return; }
  root.classList.remove('hidden'); $('sectionResizer').classList.remove('hidden');
  const title=document.createElement('div'); title.className='section-title';
  const strong=document.createElement('strong'); strong.textContent='STOMP 帧头';
  const count=document.createElement('span'); count.className='muted'; count.textContent=`${headers.length} 个 Header`;
  const copy=document.createElement('button'); copy.className='text-btn'; copy.textContent='复制 Headers'; copy.addEventListener('click',()=>copyText(currentHeadersText()));
  const toggle=document.createElement('button'); toggle.className='section-toggle'; toggle.type='button'; toggle.dataset.section='headerOverview'; toggle.title='收缩 / 展开 STOMP 帧头';
  title.append(toggle,strong,count,copy); root.append(title);
  const grid=document.createElement('div'); grid.className='header-grid';
  if(command) appendInfoCard(grid,'Command',command,'accent');
  const important=['destination','subscription','message-id','content-type','content-length','content-encoding','redelivered','__TypeId__'];
  const headerKinds={destination:'info',subscription:'purple','message-id':'accent','content-type':'warn','content-length':'warn','content-encoding':'purple','__TypeId__':'info'};
  const ordered=[...headers].sort((a,b)=>{const ai=important.indexOf(a.key.toLowerCase()),bi=important.indexOf(b.key.toLowerCase());return (ai<0?999:ai)-(bi<0?999:bi);});
  ordered.forEach(h=>appendInfoCard(grid,h.key,h.value,headerKinds[h.key.toLowerCase()]||'')); root.append(grid);
  setSectionCollapsed('headerOverview', root.classList.contains('collapsed'));
}
function renderDetail() {
  const has = !!currentItem; $('detailEmpty').classList.toggle('hidden', has); $('detailContent').classList.toggle('hidden', !has);
  if (!has) { $('detailTitle').textContent = '消息详情'; $('detailSubtitle').textContent = '选择左侧消息查看解析结果'; return; }
  currentAnalysis = WSIParser.analyze(currentItem.raw);
  const dir = directionOf(currentItem);
  $('detailTitle').textContent = `${directionLabel(currentItem)} · ${currentAnalysis.format} · ${currentAnalysis.format === 'STOMP' ? (currentAnalysis.parsed.command || 'Frame') : 'Payload'}`;
  $('detailSubtitle').textContent = `${dateOf(currentItem.at)}  |  ${currentItem.socketUrl || currentItem.pageUrl}`;
  const strip = $('summaryStrip'); strip.replaceChildren();
  addChip(strip, '方向', directionLabel(currentItem), dir === 'out' ? 'dir-out' : 'dir-in');
  addChip(strip, '连接', currentItem.socketId || '未知'); addChip(strip, '协议', currentItem.protocol || '未协商'); addChip(strip, '大小', `${currentItem.size || currentItem.raw.length} chars`);
  if (currentAnalysis.format === 'STOMP') {
    const p = currentAnalysis.parsed;
    addChip(strip, 'Command', p.command, 'ok'); if (p.destination) addChip(strip, 'Destination', p.destination);
    addChip(strip, 'Body', p.bodyType === 'json' ? 'JSON' : 'TEXT', p.bodyType === 'json' ? 'ok' : 'warn');
    if (p.jsonError) addChip(strip, 'JSON', '解析失败', 'warn');
    $('bodyStatus').textContent = p.bodyType === 'json' ? 'JSON 解析成功' : (p.jsonError ? 'JSON 解析失败' : '文本 Body');
    $('bodyInfo').textContent = `${p.bodyRaw.length.toLocaleString()} 字符`;
    $('bodyTypeLabel').textContent = p.bodyType === 'json' ? 'JSON' : 'TEXT';
    $('bodyCode').innerHTML = p.bodyType === 'json' ? highlightJSON(p.body) : escHtml(p.bodyRaw);
    renderHeaderOverview(p.headers, p.command);
    renderTree(p.bodyType === 'json' ? p.body : p.bodyRaw);
    renderHeaders(p.headers);
  } else if (currentAnalysis.format === 'JSON') {
    $('bodyStatus').textContent = 'JSON 解析成功'; $('bodyInfo').textContent = `${JSON.stringify(currentAnalysis.parsed).length.toLocaleString()} 字符`; $('bodyTypeLabel').textContent='JSON'; $('bodyCode').innerHTML = highlightJSON(currentAnalysis.parsed); renderHeaderOverview([], ''); renderTree(currentAnalysis.parsed); renderHeaders([]);
  } else {
    $('bodyStatus').textContent = '普通文本'; $('bodyInfo').textContent = `${String(currentAnalysis.parsed).length.toLocaleString()} 字符`; $('bodyTypeLabel').textContent='TEXT'; $('bodyCode').innerHTML = escHtml(currentAnalysis.parsed); renderHeaderOverview([], ''); renderTree(currentAnalysis.parsed); renderHeaders([]);
  }
  $('rawCode').textContent = currentItem.raw;
  renderMeta(); switchTab(document.querySelector('.tab.active')?.dataset.tab || 'body');
}
function renderHeaders(headers) {
  const body = $('headersTable'); body.replaceChildren();
  const rows = currentAnalysis?.format === 'STOMP' ? [{key:':command',value:currentAnalysis.parsed.command}, ...headers] : [];
  if (!rows.length) { const tr = document.createElement('tr'), td = document.createElement('td'); td.colSpan = 2; td.textContent = '此消息没有 STOMP Header'; tr.append(td); body.append(tr); return; }
  rows.forEach(h => { const tr = document.createElement('tr'), a = document.createElement('td'), b = document.createElement('td'); a.textContent = h.key; a.dataset.copy = h.key; b.textContent = h.value; b.dataset.copy = String(h.value ?? ''); b.title='点击复制'; tr.append(a,b); body.append(tr); });
}
function renderMeta() {
  const tbody = $('metaTable'); tbody.replaceChildren();
  const values = [['接收时间', dateOf(currentItem.at)], ['页面地址', currentItem.pageUrl], ['WebSocket 地址', currentItem.socketUrl], ['连接 ID', currentItem.socketId], ['子协议', currentItem.protocol || '(none)'], ['数据类型', currentItem.dataType], ['字符数', currentItem.raw.length], ['解析类型', currentAnalysis.format], ['Frame 状态', currentAnalysis.format === 'STOMP' ? (currentAnalysis.parsed.ok ? '解析完成' : currentAnalysis.parsed.error) : '—']];
  values.forEach(([k,v]) => { const tr=document.createElement('tr'), a=document.createElement('td'), b=document.createElement('td'); a.textContent=k; a.dataset.copy=k; b.textContent=String(v ?? ''); b.dataset.copy=String(v ?? ''); b.title='点击复制'; tr.append(a,b); tbody.append(tr); });
}
function makeTree(value, key='') {
  const wrap = document.createElement('div'); wrap.className = 'tree-node';
  const isObj = value !== null && typeof value === 'object';
  const entries = isObj ? (Array.isArray(value) ? value.map((v,i)=>[i,v]) : Object.entries(value)) : [];
  const line = document.createElement('div'); line.className = 'tree-line';
  const toggle = document.createElement('span'); toggle.className='tree-toggle'; toggle.textContent=isObj?(entries.length?'▾':'▸'):'';
  const keyEl = document.createElement('span'); keyEl.className='tree-key'; keyEl.textContent=key === '' ? '' : (typeof key === 'number' ? `[${key}]` : `"${key}"`);
  line.append(toggle,keyEl);
  const val = document.createElement('span');
  if (isObj) { const p=document.createElement('span');p.className='tree-punc';p.textContent=Array.isArray(value)?`Array(${entries.length}) [`:`Object {${entries.length}}`;line.append(val);val.replaceChildren(p); }
  else { val.className = value === null ? 'tree-null' : typeof value === 'string' ? 'tree-string' : typeof value === 'number' ? 'tree-number' : 'tree-boolean'; val.textContent = value === null ? 'null' : typeof value === 'string' ? JSON.stringify(value) : String(value); line.append(val); }
  wrap.append(line);
  if (isObj && entries.length) {
    const children=document.createElement('div'); children.className='tree-children'; entries.forEach(([k,v])=>children.append(makeTree(v,k)));
    toggle.addEventListener('click',()=>{const closed=children.classList.toggle('hidden');toggle.textContent=closed?'▸':'▾';}); wrap.append(children);
  }
  return wrap;
}
function renderTree(value) { const root=$('treeView');root.replaceChildren(makeTree(value)); }
function switchTab(name) {
  document.querySelectorAll('.tab').forEach(t=>t.classList.toggle('active',t.dataset.tab===name));
  ['body','tree','headers','raw','meta'].forEach(k=>$('tab'+k[0].toUpperCase()+k.slice(1)).classList.toggle('hidden',k!==name));
}
function setPaused(value) { paused=value; $('pauseBtn').textContent=paused?'继续':'暂停'; $('statusText').textContent=paused?'已暂停捕获':'正在监听'; $('liveDot').classList.toggle('paused',paused); }
function copyText(text) {
  const value = String(text ?? '');
  const fallback = () => {
    const ta = document.createElement('textarea');
    ta.value = value; ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:0;left:-9999px;opacity:0';
    document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, value.length);
    let ok = false; try { ok = document.execCommand('copy'); } catch (_) {}
    ta.remove(); return ok;
  };
  const done = ok => notify(ok ? '已复制到剪贴板' : '复制失败，请检查浏览器权限');
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(value).then(() => done(true)).catch(() => done(fallback()));
  else done(fallback());
}
function currentBodyText() {
  if (!currentAnalysis) return '';
  const p = currentAnalysis.format === 'STOMP' ? currentAnalysis.parsed.body : currentAnalysis.parsed;
  return typeof p === 'string' ? p : JSON.stringify(p, null, 2);
}
function currentHeadersText() {
  if (currentAnalysis?.format !== 'STOMP') return '';
  const p = currentAnalysis.parsed;
  return [`:command: ${p.command || ''}`, ...p.headers.map(h => `${h.key}: ${h.value}`)].join('\n');
}
function currentMetaText() {
  return [...$('metaTable').querySelectorAll('tr')].map(tr => [...tr.children].map(td => td.textContent).join('：')).join('\n');
}
function download(filename, content, mime) { const blob=new Blob([content],{type:mime}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000); }
function exportData() { chrome.runtime.sendMessage({type:'WSI_EXPORT'}, data=>{ if(chrome.runtime.lastError){notify('导出失败');return;} const safe=(data.messages||[]).map(m=>({ ...m, analysis: WSIParser.analyze(m.raw) })); download(`websocket-inspector-${new Date().toISOString().replace(/[:.]/g,'-')}.json`,JSON.stringify({exportedAt:data.exportedAt,messages:safe,events:data.events},null,2),'application/json');notify('导出文件已生成'); }); }
function initResizers() {
  const workspace = document.querySelector('.workspace'), pane = document.querySelector('.message-pane');
  const paneResizer = $('paneResizer'), paneToggle = $('paneToggle'), sectionResizer = $('sectionResizer');
  const tabBody = $('tabBody'), overview = $('headerOverview');
  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
  const read = key => { try { return localStorage.getItem(key); } catch (_) { return null; } };
  const save = (key, value) => { try { value === null ? localStorage.removeItem(key) : localStorage.setItem(key, String(value)); } catch (_) {} };
  const maxPane = () => Math.max(190, workspace.getBoundingClientRect().width - 320);

  const savedPane = Number(read('wsi-pane-width'));
  let lastPaneWidth = savedPane > 0 ? clamp(savedPane, 190, maxPane()) : 0;
  if (savedPane > 0) workspace.style.setProperty('--pane-width', lastPaneWidth + 'px');
  const savedOverview = Number(read('wsi-overview-height'));
  if (savedOverview > 0) tabBody.style.setProperty('--overview-height', savedOverview + 'px');

  const setPaneCollapsed = collapsed => {
    if (collapsed) {
      const current = pane.getBoundingClientRect().width;
      if (current > 0) lastPaneWidth = current;
      workspace.style.setProperty('--pane-width', '0px');
    } else {
      const target = lastPaneWidth > 0 ? lastPaneWidth : clamp(260, 190, maxPane());
      workspace.style.setProperty('--pane-width', target + 'px');
      lastPaneWidth = target;
      save('wsi-pane-width', Math.round(target));
    }
    workspace.classList.toggle('pane-collapsed', collapsed);
    paneToggle.textContent = collapsed ? '›' : '‹';
    paneToggle.title = collapsed ? '展开消息列表' : '收缩消息列表';
    save('wsi-pane-collapsed', collapsed ? '1' : '0');
  };

  paneResizer.addEventListener('pointerdown', e => {
    if (e.button !== 0 || e.target.closest('#paneToggle')) return;
    e.preventDefault();
    paneResizer.setPointerCapture(e.pointerId);
    paneResizer.classList.add('dragging'); document.body.classList.add('resizing');
    const startX = e.clientX, startW = pane.getBoundingClientRect().width, total = workspace.getBoundingClientRect().width;
    const move = ev => {
      let w = clamp(startW + ev.clientX - startX, 0, Math.max(190, total - 320));
      if (w < 60) w = 0;
      if (w > 0) lastPaneWidth = w;
      workspace.style.setProperty('--pane-width', w + 'px');
      workspace.classList.toggle('pane-collapsed', w === 0);
      paneToggle.textContent = w === 0 ? '›' : '‹';
    };
    const up = () => {
      paneResizer.classList.remove('dragging'); document.body.classList.remove('resizing');
      paneResizer.removeEventListener('pointermove', move); paneResizer.removeEventListener('pointerup', up); paneResizer.removeEventListener('pointercancel', up);
      const w = pane.getBoundingClientRect().width;
      if (w > 0) { lastPaneWidth = w; save('wsi-pane-width', Math.round(w)); }
      save('wsi-pane-collapsed', w < 1 ? '1' : '0');
    };
    paneResizer.addEventListener('pointermove', move);
    paneResizer.addEventListener('pointerup', up);
    paneResizer.addEventListener('pointercancel', up);
  });
  paneResizer.addEventListener('dblclick', e => { if (e.target.closest('#paneToggle')) return; setPaneCollapsed(!workspace.classList.contains('pane-collapsed')); });
  paneToggle.addEventListener('click', e => { e.stopPropagation(); setPaneCollapsed(!workspace.classList.contains('pane-collapsed')); });
  if (read('wsi-pane-collapsed') === '1') setPaneCollapsed(true);

  sectionResizer.addEventListener('pointerdown', e => {
    if (e.button !== 0 || overview.classList.contains('hidden')) return;
    e.preventDefault();
    sectionResizer.setPointerCapture(e.pointerId);
    sectionResizer.classList.add('dragging'); document.body.classList.add('resizing-row');
    const startY = e.clientY, startH = overview.getBoundingClientRect().height;
    const maxH = Math.max(120, tabBody.getBoundingClientRect().height - 170);
    const move = ev => tabBody.style.setProperty('--overview-height', clamp(startH + ev.clientY - startY, 88, maxH) + 'px');
    const up = () => {
      sectionResizer.classList.remove('dragging'); document.body.classList.remove('resizing-row');
      sectionResizer.removeEventListener('pointermove', move); sectionResizer.removeEventListener('pointerup', up); sectionResizer.removeEventListener('pointercancel', up);
      save('wsi-overview-height', Math.round(overview.getBoundingClientRect().height));
    };
    sectionResizer.addEventListener('pointermove', move);
    sectionResizer.addEventListener('pointerup', up);
    sectionResizer.addEventListener('pointercancel', up);
  });
  sectionResizer.addEventListener('dblclick', () => { tabBody.style.removeProperty('--overview-height'); save('wsi-overview-height', null); notify('帧头区域高度已重置'); });
}
function initSections() {
  for (const id of ['headerOverview', 'bodySection']) {
    let collapsed = false;
    try { collapsed = localStorage.getItem('wsi-collapsed-' + id) === '1'; } catch (_) {}
    setSectionCollapsed(id, collapsed);
  }
}
initResizers();
initSections();

$('searchInput').addEventListener('input',renderList); $('directionFilter').addEventListener('change',renderList); $('typeFilter').addEventListener('change',renderList); $('sortFilter').addEventListener('change',renderList);
$('pauseBtn').addEventListener('click',()=>chrome.runtime.sendMessage({type:'WSI_PAUSE',paused:!paused},r=>setPaused(r?.paused ?? !paused)));
$('clearBtn').addEventListener('click',()=>chrome.runtime.sendMessage({type:'WSI_CLEAR'},()=>{allMessages=[];allEvents=[];selectedId=null;currentItem=null;socketIds.clear();totalReceived=0;renderList();renderDetail();notify('消息缓存已清空');}));
$('exportBtn').addEventListener('click',exportData);
$('copyPrettyBtn').addEventListener('click',()=>currentBodyText()&&copyText(currentBodyText()));
$('copyBodyInlineBtn').addEventListener('click',()=>currentBodyText()&&copyText(currentBodyText()));
$('copyRawInlineBtn').addEventListener('click',()=>currentItem&&copyText(currentItem.raw));
$('copyHeadersBtn').addEventListener('click',()=>currentHeadersText()&&copyText(currentHeadersText()));
$('copyTreeBtn').addEventListener('click',()=>currentBodyText()&&copyText(currentBodyText()));
$('copyMetaBtn').addEventListener('click',()=>currentMetaText()&&copyText(currentMetaText()));
document.addEventListener('click',e=>{
  const toggle=e.target.closest('.section-toggle');
  if(toggle){const id=toggle.dataset.section;setSectionCollapsed(id,!$(id).classList.contains('collapsed'));return;}
  const el=e.target.closest('[data-copy]');
  if(el)copyText(el.dataset.copy);
});
$('formatBodyBtn').addEventListener('click',()=>{if(currentItem)renderDetail();});
$('expandTreeBtn').addEventListener('click',()=>document.querySelectorAll('#treeView .tree-children').forEach(x=>x.classList.remove('hidden')));
$('collapseTreeBtn').addEventListener('click',()=>document.querySelectorAll('#treeView .tree-children').forEach(x=>x.classList.add('hidden')));
document.querySelectorAll('.tab').forEach(t=>t.addEventListener('click',()=>switchTab(t.dataset.tab)));
chrome.runtime.onMessage.addListener(msg=>{
  if(msg.type==='WSI_MESSAGE'){allMessages.unshift(msg.item);if(allMessages.length>2000)allMessages.length=2000;totalReceived=msg.totalReceived||totalReceived+1;renderList();if(!selectedId)selectMessage(msg.item.id);}
  if(msg.type==='WSI_EVENT'){allEvents.unshift(msg.event);const d=msg.event.data||{};if(d.socketId)socketIds.add(d.socketId);renderList();}
  if(msg.type==='WSI_STATUS')setPaused(msg.paused);
  if(msg.type==='WSI_CLEARED'){allMessages=[];selectedId=null;currentItem=null;totalReceived=0;socketIds.clear();renderList();renderDetail();}
});
chrome.runtime.sendMessage({type:'WSI_GET_STATE'},state=>{
  if(chrome.runtime.lastError||!state){$('statusText').textContent='等待扩展连接';return;}
  allMessages=state.messages||[];allEvents=state.events||[];paused=!!state.paused;totalReceived=state.totalReceived||allMessages.length;
  allEvents.forEach(e=>{if(e.data?.socketId)socketIds.add(e.data.socketId);});allMessages.forEach(m=>{if(m.socketId)socketIds.add(m.socketId);});
  setPaused(paused);renderList();if(allMessages.length)selectMessage(allMessages[0].id);
});
