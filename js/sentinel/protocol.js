/**
 * 电子哨兵 · WebSocket 实时通信客户端
 * 协议定义见 docs/sentinel/protocol.md
 */
(function () {
  'use strict';

  window.PortTwin = window.PortTwin || {};

  function createClient({ onMessage, onStatus }) {
    let ws = null;
    let connected = false;
    let kernelOnline = false;
    let lastKernelTs = 0;
    let reconnectTimer = null;
    let destroyed = false;

    function notifyStatus() {
      if (typeof onStatus === 'function') {
        onStatus({ connected, kernelOnline, lastKernelTs });
      }
    }

    function connect() {
      if (destroyed) return;
      if (!window.location || !window.location.host || window.location.protocol === 'file:') {
        notifyStatus();
        return;
      }
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${proto}//${window.location.host}/ws`;
      try {
        ws = new WebSocket(url);
      } catch (e) {
        scheduleReconnect();
        return;
      }

      ws.addEventListener('open', () => {
        connected = true;
        send({ type: 'hello', role: 'twin', name: 'port-sentinel-twin' });
        notifyStatus();
      });

      ws.addEventListener('message', (ev) => {
        let msg = null;
        try {
          msg = JSON.parse(ev.data);
        } catch (e) {
          return;
        }
        if (!msg || typeof msg.type !== 'string') return;
        if (msg.from === 'kernel' || msg.from === 'terminal' || msg.from === 'hil') {
          if (msg.from === 'kernel') {
            kernelOnline = true;
            lastKernelTs = Date.now();
            notifyStatus();
          }
        }
        if (typeof onMessage === 'function') {
          onMessage(msg);
        }
      });

      ws.addEventListener('close', () => {
        connected = false;
        notifyStatus();
        scheduleReconnect();
      });

      ws.addEventListener('error', () => {
        connected = false;
        notifyStatus();
      });
    }

    function scheduleReconnect() {
      if (destroyed || reconnectTimer) return;
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        connect();
      }, 3000);
    }

    function send(obj) {
      if (!ws || ws.readyState !== 1) return false;
      try {
        ws.send(JSON.stringify(Object.assign({ ts: Date.now() }, obj)));
        return true;
      } catch (e) {
        return false;
      }
    }

    function destroy() {
      destroyed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (ws) ws.close();
    }

    connect();

    return {
      send,
      destroy,
      isConnected: () => connected,
      hasKernel: () => kernelOnline,
    };
  }

  window.PortTwin.SentinelClient = { createClient };
})();
