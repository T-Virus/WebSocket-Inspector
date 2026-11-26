'use strict';
const MAX_MESSAGES = 2000;
const MAX_EVENTS = 300;
let messages = [];
let events = [];
let paused = false;
let totalReceived = 0;

chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
});
chrome.runtime.onStartup?.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
});

function broadcast(payload) {
  chrome.runtime.sendMessage(payload).catch(() => {});
}
function addEvent(packet) {
  events.unshift({ id: crypto.randomUUID(), at: packet.at || Date.now(), kind: packet.kind, pageUrl: packet.pageUrl, data: packet.data });
  if (events.length > MAX_EVENTS) events.length = MAX_EVENTS;
  broadcast({ type: 'WSI_EVENT', event: events[0] });
}
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message !== 'object') return;
  if (message.type === 'WSI_CAPTURE') {
    const packet = message.packet || {};
    if (packet.kind === 'message') {
      totalReceived++;
      if (!paused) {
        const item = {
          id: crypto.randomUUID(), at: packet.at || Date.now(),
          tabId: sender.tab?.id ?? null, frameId: sender.frameId ?? 0,
          pageUrl: packet.pageUrl || sender.tab?.url || '',
          socketId: packet.data?.socketId || '', socketUrl: packet.data?.url || '',
          protocol: packet.data?.protocol || '', dataType: packet.data?.dataType || 'text',
          direction: packet.data?.direction === 'out' ? 'out' : 'in',
          size: packet.data?.size || 0, raw: String(packet.data?.data ?? '')
        };
        messages.unshift(item);
        if (messages.length > MAX_MESSAGES) messages.length = MAX_MESSAGES;
        broadcast({ type: 'WSI_MESSAGE', item, totalReceived });
      }
    } else addEvent(packet);
    return;
  }
  if (message.type === 'WSI_GET_STATE') {
    sendResponse({ messages, events, paused, totalReceived, maxMessages: MAX_MESSAGES });
    return true;
  }
  if (message.type === 'WSI_PAUSE') {
    paused = !!message.paused;
    broadcast({ type: 'WSI_STATUS', paused, totalReceived });
    sendResponse({ paused });
    return true;
  }
  if (message.type === 'WSI_CLEAR') {
    messages = []; events = []; totalReceived = 0;
    broadcast({ type: 'WSI_CLEARED' });
    sendResponse({ ok: true });
    return true;
  }
  if (message.type === 'WSI_EXPORT') {
    sendResponse({ messages, events, exportedAt: new Date().toISOString() });
    return true;
  }
});
