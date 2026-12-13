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
    let terminalOnline = false;
    let mobileOnline = false;
    let lastKernelTs = 0;
    let reconnectTimer = null;
    let destroyed = false;

    function notifyStatus() {
      if (typeof onStatus === 'function') {
        onStatus({ connected, kernelOnline, terminalOnline, mobileOnline, lastKernelTs });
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
        if (msg.from === 'kernel' || msg.from === 'terminal' || msg.from === 'mobile') {
          let changed = false;
          if (msg.from === 'kernel') {
            if (!kernelOnline) changed = true;
            kernelOnline = true;
            lastKernelTs = Date.now();
          }
          if (msg.from === 'terminal') {
            if (!terminalOnline) changed = true;
            terminalOnline = true;
            lastKernelTs = Date.now();
          }
          if (msg.from === 'mobile') {
            if (!mobileOnline) changed = true;
            mobileOnline = true;
          }
          if (changed) notifyStatus();
        }
        if (msg.type === 'link' && msg.state === 'offline' && msg.reason === 'terminal_disconnected') {
          terminalOnline = false;
          kernelOnline = false;
          notifyStatus();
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
      hasMobile: () => mobileOnline,
    };
  }

  window.PortTwin.SentinelClient = { createClient };
})();
