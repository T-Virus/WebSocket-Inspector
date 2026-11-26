(() => {
  'use strict';
  const FLAG = '__WSI_V2_HOOKED__';
  if (window[FLAG]) return;
  Object.defineProperty(window, FLAG, { value: true, configurable: false });
  const NativeWebSocket = window.WebSocket;
  if (!NativeWebSocket) return;
  const MAX_CHARS = 1_500_000;
  const emit = (kind, data) => {
    try { window.postMessage({ __wsi_v2__: true, kind, data, pageUrl: location.href, at: Date.now() }, '*'); } catch (_) {}
  };
  const safeValue = async value => {
    try {
      if (typeof value === 'string') return value.slice(0, MAX_CHARS);
      if (value instanceof ArrayBuffer) return new TextDecoder().decode(value.slice(0, MAX_CHARS * 2));
      if (ArrayBuffer.isView(value)) return new TextDecoder().decode(value.buffer.slice(value.byteOffset, value.byteOffset + Math.min(value.byteLength, MAX_CHARS * 2)));
      if (value instanceof Blob) return (await value.slice(0, MAX_CHARS * 2).text()).slice(0, MAX_CHARS);
      return String(value).slice(0, MAX_CHARS);
    } catch (_) { return '[Unable to decode WebSocket payload]'; }
  };
  const sockets = new WeakSet();
  const socketRegistry = new WeakMap();
  const nativeSend = NativeWebSocket.prototype.send;
  if (typeof nativeSend === 'function') {
    NativeWebSocket.prototype.send = function (data) {
      const socketId = socketRegistry.get(this);
      let sent = false;
      try {
        const result = nativeSend.call(this, data);
        sent = true;
        return result;
      } finally {
        if (sent && socketId) {
          safeValue(data).then(payload => emit('message', {
            socketId, url: this.url, protocol: this.protocol, data: payload,
            dataType: typeof data === 'string' ? 'text' : (data && data.constructor ? data.constructor.name : 'binary'),
            size: typeof payload === 'string' ? payload.length : 0, direction: 'out'
          }));
        }
      }
    };
  }
  const WrappedWebSocket = new Proxy(NativeWebSocket, {
    construct(target, args, newTarget) {
      const socket = Reflect.construct(target, args, newTarget);
      if (!sockets.has(socket)) {
        sockets.add(socket);
        const socketId = 'ws-' + Math.random().toString(36).slice(2, 10);
        socketRegistry.set(socket, socketId);
        emit('socket', { event: 'created', socketId, url: String(args[0] || ''), protocol: socket.protocol || '', readyState: socket.readyState });
        socket.addEventListener('open', () => emit('socket', { event: 'open', socketId, url: socket.url, protocol: socket.protocol, readyState: socket.readyState }));
        socket.addEventListener('close', e => emit('socket', { event: 'close', socketId, url: socket.url, code: e.code, reason: e.reason, wasClean: e.wasClean, readyState: socket.readyState }));
        socket.addEventListener('error', () => emit('socket', { event: 'error', socketId, url: socket.url }));
        socket.addEventListener('message', async e => {
          const payload = await safeValue(e.data);
          emit('message', { socketId, url: socket.url, protocol: socket.protocol, data: payload, dataType: typeof e.data === 'string' ? 'text' : (e.data && e.data.constructor ? e.data.constructor.name : 'binary'), size: typeof payload === 'string' ? payload.length : 0, direction: 'in' });
        });
      }
      return socket;
    }
  });
  try { window.WebSocket = WrappedWebSocket; } catch (_) {}
})();
