// Stands in for TikFinity Desktop so the comment flow can be tested without a TikTok LIVE.
// Close TikFinity first (both use port 21213), run `node tools/fake-tikfinity.js`,
// press "Kết nối reader" on the dashboard, then type a comment and press Enter.
const http = require('node:http');
const { createHash } = require('node:crypto');
const readline = require('node:readline');

const clients = new Set();
const server = http.createServer();

server.on('upgrade', (request, socket) => {
  const accept = createHash('sha1').update(`${request.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  clients.add(socket);
  socket.on('error', () => clients.delete(socket));
  socket.on('close', () => clients.delete(socket));
  // Incoming frames are ignored except "close".
  socket.on('data', (data) => { if ((data[0] & 0x0f) === 8) { clients.delete(socket); socket.end(); } });
  console.log('Dashboard reader đã kết nối.');
});

function textFrame(text) {
  const payload = Buffer.from(text);
  const header = payload.length < 126
    ? Buffer.from([0x81, payload.length])
    : Buffer.from([0x81, 126, payload.length >> 8, payload.length & 255]);
  return Buffer.concat([header, payload]);
}

let count = 0;
function send(comment) {
  const event = { event: 'chat', data: { msgId: `fake-${Date.now()}-${++count}`, nickname: 'Khách thử', comment: comment.slice(0, 1000) } };
  clients.forEach((socket) => socket.write(textFrame(JSON.stringify(event))));
  console.log(clients.size ? `Đã gửi: ${comment}` : 'Chưa có reader nào kết nối. Bấm "Kết nối reader" trên dashboard.');
}

server.on('error', (error) => {
  console.error(error.code === 'EADDRINUSE' ? 'Cổng 21213 đang bận. Hãy tắt TikFinity rồi chạy lại.' : error.message);
  process.exit(1);
});
server.listen(Number(process.env.FAKE_PORT || 21213), '127.0.0.1', () => {
  console.log('Giả lập TikFinity đang chạy. Gõ bình luận rồi Enter (Ctrl+C để thoát).');
  readline.createInterface({ input: process.stdin }).on('line', (line) => { if (line.trim()) send(line.trim()); });
});
