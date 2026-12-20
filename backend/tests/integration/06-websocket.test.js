// WebSocket server (spec §6.2): clients connect at /ws and receive every broadcast.
const http = require('http');
const WebSocket = require('ws');
const { createApp } = require('../../src/app');
const { initWebSocket, broadcast, closeWebSocket } = require('../../src/websocket/server');
const pool = require('../../src/db/pool');

let server;
let url;

beforeAll(async () => {
  server = http.createServer(createApp());
  initWebSocket(server);
  await new Promise((resolve) => server.listen(0, resolve)); // any free port
  url = `ws://localhost:${server.address().port}/ws`;
});

afterAll(async () => {
  closeWebSocket();
  await new Promise((resolve) => server.close(resolve));
  await pool.end();
});

// Opens a client and collects the messages it receives.
function connect() {
  const client = new WebSocket(url);
  client.messages = [];
  client.on('message', (data) => client.messages.push(JSON.parse(data)));
  return new Promise((resolve) => client.on('open', () => resolve(client)));
}

// Waits until the client has received n messages.
const waitFor = (client, n) => new Promise((resolve) => {
  const check = () => (client.messages.length >= n ? resolve(client.messages) : setTimeout(check, 10));
  check();
});

test('a new client receives a CONNECTED message', async () => {
  const client = await connect();
  const [first] = await waitFor(client, 1);
  expect(first.type).toBe('CONNECTED');
  client.close();
});

test('broadcast sends the event to every connected client', async () => {
  const a = await connect();
  const b = await connect();
  await Promise.all([waitFor(a, 1), waitFor(b, 1)]);

  broadcast('CHECKIN_EVENT', { gym_id: 'g1', member_name: 'Test Member', current_occupancy: 5 });

  for (const client of [a, b]) {
    const messages = await waitFor(client, 2);
    expect(messages[1]).toEqual({
      type: 'CHECKIN_EVENT', gym_id: 'g1', member_name: 'Test Member', current_occupancy: 5,
    });
    client.close();
  }
});
