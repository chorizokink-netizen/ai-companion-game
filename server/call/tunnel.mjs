import { timingSafeEqual } from 'node:crypto';
import { WebSocket, WebSocketServer } from 'ws';

export const PAGES_ORIGIN = 'https://chorizokink-netizen.github.io';
const HEALTH = '/api/call/health';
const TURN = '/api/call/turn';
const END = '/api/call/end';
export const CALL_SOCKET = '/api/call/socket';
export const callTunnelMethod = path => path === HEALTH ? 'GET' : (path === TURN || path === END) ? 'POST' : undefined;
export const validTunnelToken = token => typeof token === 'string' && /^[A-Za-z0-9_-]{43,128}$/.test(token);
const sameToken = (value, wanted) => validTunnelToken(value) && value.length === wanted.length &&
  timingSafeEqual(Buffer.from(value), Buffer.from(wanted));
export const authorizedTunnel = (header, expected) => typeof header === 'string' &&
  header.startsWith('Bearer ') && sameToken(header.slice(7), expected);

const ALLOWED_HEADERS = new Set(['authorization', 'content-type']);
export function tunnelPreflight(req, method) {
  if (!method || req.headers.origin !== PAGES_ORIGIN || req.headers['access-control-request-method'] !== method) return null;
  const asked = (req.headers['access-control-request-headers'] ?? '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
  if (!asked.every(name => ALLOWED_HEADERS.has(name))) return null;
  return {
    'access-control-allow-methods':method, 'access-control-allow-headers':'Authorization, Content-Type',
    'access-control-max-age':'600', 'vary':'Origin, Access-Control-Request-Method, Access-Control-Request-Headers'
  };
}

const MAX_EVENT = 3_000_000;
const policyCodes = new Set(['INVALID_JSON','INVALID_CALL_ID','MESSAGE_REQUIRED','ADULT_CONFIRMATION_REQUIRED','BODY_TOO_LARGE']);
const jsonObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const refusal = (socket, code, label) => socket.end('HTTP/1.1 '+code+' '+label+
  '\r\nConnection: close\r\nContent-Length: 0\r\nCache-Control: no-store\r\n\r\n');
const send = (socket, frame) => new Promise((resolve, reject) => {
  if (socket.readyState !== WebSocket.OPEN) return reject(new Error('Closed'));
  socket.send(frame, err => err ? reject(err) : resolve());
});

async function forward(socket, response, signal) {
  const decoder = new TextDecoder();
  let unread = '';
  for await (const chunk of response.body) {
    signal.throwIfAborted();
    unread += decoder.decode(chunk, { stream:true });
    let end;
    while ((end = unread.indexOf('\n')) !== -1) {
      const row = unread.slice(0, end);
      unread = unread.slice(end+1);
      if (row.length > MAX_EVENT) throw new Error('Voice event too large');
      if (row) await send(socket,row);
    }
    if (unread.length > MAX_EVENT) throw new Error('Voice event too large');
  }
  unread += decoder.decode();
  if (unread.trim()) throw new Error('Incomplete voice event');
}

export function installTunnelSocket(app, {token, maxBodyBytes}) {
  const server = new WebSocketServer({
    noServer:true, clientTracking:true, perMessageDeflate:false,
    maxPayload:maxBodyBytes+512, closeTimeout:1000
  });
  const slots = 6;
  app.on('upgrade', (req, stream, head) => {
    // WebSocket does not have a browser CORS preflight. Check Origin before
    // sending 101, and reject subprotocol/URL credentials by design.
    stream.on('error', ()=>{});
    if (req.url !== CALL_SOCKET) return refusal(stream,404,'Not Found');
    if (req.headers.origin !== PAGES_ORIGIN || req.headers['sec-websocket-protocol'] !== undefined) {
      return refusal(stream,403,'Forbidden');
    }
    if (server.clients.size >= slots) return refusal(stream,503,'Service Unavailable');
    server.handleUpgrade(req,stream,head,socket=>server.emit('connection',socket));
  });
  server.on('connection', socket => {
    const stop = new AbortController();
    const authDeadline = setTimeout(()=>socket.close(1008,'Pairing required'),2000);
    const turnDeadline = setTimeout(()=>{ stop.abort(); socket.close(1013,'Try again'); },35_000);
    authDeadline.unref();
    turnDeadline.unref();
    let began = false;
    socket.on('error',()=>stop.abort());
    socket.once('close', ()=>{
      stop.abort();
      clearTimeout(authDeadline);
      clearTimeout(turnDeadline);
    });
    socket.on('message', async (raw, binary) => {
      if (began) {
        stop.abort();
        socket.close(1008,'One turn per connection');
        return;
      }
      began = true;
      clearTimeout(authDeadline);
      let frame;
      try { frame = JSON.parse(raw.toString()); } catch {}
      if (binary || !jsonObject(frame) || !sameToken(frame.token,token) ||
          !jsonObject(frame.turn) || !Object.keys(frame).every(key=>key === 'token' || key === 'turn')) {
        return socket.close(1008,'Pairing required');
      }
      const payload = JSON.stringify(frame.turn);
      if (Buffer.byteLength(payload) > maxBodyBytes) return socket.close(1008,'Turn too large');
      try {
        // A fixed local address, never derived from Host, Origin or the frame.
        // Reuse the turn HTTP handler and its audience, body and concurrency checks.
        const address = app.address();
        if (!address || typeof address === 'string') throw new Error('Call listener unavailable');
        const response = await fetch('http://127.0.0.1:'+address.port+TURN,{
          method:'POST', redirect:'error', signal:stop.signal,
          headers:{'content-type':'application/json', authorization:'Bearer '+token},
          body:payload
        });
        if (!response.ok) {
          const code = (await response.json().catch(()=>({}))).error;
          await send(socket,JSON.stringify({type:'error',code:policyCodes.has(code)?code:
            response.status===429?'TRY_AGAIN_LATER':'CALL_INTERRUPTED'}));
          return socket.close(response.status===429 || response.status>=500 ? 1013 : 1008,'Call unavailable');
        }
        await forward(socket,response,stop.signal);
        socket.close(1000);
      } catch {
        if (!stop.signal.aborted) socket.close(1013,'Try again');
      }
    });
  });
  app.once('close',()=>{
    for (const socket of server.clients) socket.terminate();
    server.close();
  });
}
