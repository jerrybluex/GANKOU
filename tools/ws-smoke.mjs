// WebSocket 中枢冒烟测试：两个客户端互发，验证广播与留痕
const url = `ws://127.0.0.1:${process.env.PORT || 8080}/ws`;
const a = new WebSocket(url);
const b = new WebSocket(url);
let opened = 0;
const timer = setTimeout(() => { console.error('TIMEOUT'); process.exit(1); }, 4000);
b.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.type === 'verdict') {
    console.log('OK broadcast', m.from, m.point, m.conclusion, typeof m.ts);
    clearTimeout(timer);
    a.close(); b.close();
    setTimeout(() => process.exit(0), 100);
  }
};
const onOpen = () => {
  if (++opened < 2) return;
  a.send(JSON.stringify({ type: 'hello', role: 'kernel' }));
  b.send(JSON.stringify({ type: 'hello', role: 'twin' }));
  setTimeout(() => a.send(JSON.stringify({ type: 'verdict', point: 'YD-01.PM10', conclusion: 'suspect', evidence: { pad: 'x'.repeat(300) } })), 100);
};
a.onopen = onOpen;
b.onopen = onOpen;
