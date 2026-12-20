// WebSocket server: pushes live events (assignment §6.2) to every connected client.
const { WebSocketServer, WebSocket } = require('ws');

let wss = null;

// Attaches the WebSocket server to the HTTP server at /ws.
function initWebSocket(server) {
  wss = new WebSocketServer({ server, path: '/ws' });

  // Ping every 30s and drop clients that stopped answering.
  const heartbeat = setInterval(() => {
    for (const client of wss.clients) {
      if (!client.isAlive) {
        client.terminate();
        continue;
      }
      client.isAlive = false;
      client.ping();
    }
  }, 30000);

  wss.on('connection', (client) => {
    client.isAlive = true;
    client.on('pong', () => { client.isAlive = true; });
    client.send(JSON.stringify({ type: 'CONNECTED', timestamp: new Date().toISOString() }));
  });

  wss.on('close', () => clearInterval(heartbeat));
  return wss;
}

// Sends { type, ...payload } to all open clients.
function broadcast(type, payload) {
  if (!wss) return;
  const message = JSON.stringify({ type, ...payload });
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) client.send(message);
  }
}

// Closes all connections (graceful shutdown).
function closeWebSocket() {
  if (wss) wss.close();
}

module.exports = { initWebSocket, broadcast, closeWebSocket };
