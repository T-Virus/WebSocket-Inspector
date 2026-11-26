(() => {
  'use strict';
  const PREFIX = '__wsi_v2__';
  window.addEventListener('message', event => {
    if (event.source !== window || !event.data || event.data[PREFIX] !== true) return;
    const packet = event.data;
    try {
      chrome.runtime.sendMessage({ type: 'WSI_CAPTURE', packet: {
        kind: String(packet.kind || 'unknown'),
        data: packet.data,
        pageUrl: String(packet.pageUrl || location.href).slice(0, 4096),
        at: Number(packet.at) || Date.now()
      }}).catch(() => {});
    } catch (_) {}
  });
})();
