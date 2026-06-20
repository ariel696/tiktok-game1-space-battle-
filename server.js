/**
 * ╔══════════════════════════════════════════════════╗
 *  SPACE BATTLE — Servidor TikTok Live
 *  Conecta TikTok LIVE → WebSocket → space-battle.html
 * ╚══════════════════════════════════════════════════╝
 *
 * INSTALACIÓN (una sola vez, desde esta carpeta):
 *   npm install
 *
 * USO (cada vez que hagas live):
 *   node server.js @tu_usuario_tiktok TU_SESSION_ID
 *
 * Ejemplo:
 *   node server.js @pequenouniverso69 f7fbba3a57e48dd1ecd0b7b72cb27e6f
 *
 * ── ¿Cómo consigo TU_SESSION_ID? ───────────────────────────────────────────
 *   1. Abre tiktok.com en el navegador, logueado con tu cuenta.
 *   2. Presiona F12 → pestaña "Application" → "Cookies" → tiktok.com
 *   3. Busca la cookie "sessionid" y copia su Value.
 *   4. ¡No la compartas! Es como la contraseña de tu cuenta.
 *
 * El sessionId es OPCIONAL pero muy recomendado: sin él, TikTok suele
 * bloquear las conexiones desde IPs de LATAM/España con el error
 * "Your IP or country might be blocked by TikTok".
 */

const { WebcastPushConnection } = require('tiktok-live-connector');
const WebSocket = require('ws');

// ── Usuario TikTok y sessionId desde argumentos de consola ─────────────────
const rawUser   = process.argv[2];
const sessionId = process.argv[3]; // opcional — solo habilita sendMessage(), NO evita el bloqueo de IP

if (!rawUser) {
  console.error('\n❌  Falta el usuario de TikTok.');
  console.error('   Uso: node server.js tu_usuario_tiktok [TU_SESSION_ID]\n');
  process.exit(1);
}

// La librería espera el usuario SIN el símbolo "@" (ej: "soyvictoria579", no "@soyvictoria579")
const tiktokUser = rawUser.replace(/^@/, '');

if (!sessionId) {
  console.warn('\n⚠️  No pasaste un sessionId (opcional, solo necesario para enviar mensajes al chat).');
}

// ── Puerto WebSocket ───────────────────────────────────────────────────────
const WS_PORT = 8080;

// ══════════════════════════════════════════════════════════════════════════
//  SERVIDOR WEBSOCKET  (envía eventos al navegador)
// ══════════════════════════════════════════════════════════════════════════
const wss = new WebSocket.Server({ port: WS_PORT });
const clients = new Set();

wss.on('connection', (ws) => {
  clients.add(ws);
  console.log(`🌐 Navegador conectado (total: ${clients.size})`);
  ws.send(JSON.stringify({ type: 'status', msg: '🟢 Conectado al servidor Space Battle' }));
  ws.on('close', () => {
    clients.delete(ws);
    console.log(`🔌 Navegador desconectado (total: ${clients.size})`);
  });
});

function broadcast(data) {
  const json = JSON.stringify(data);
  for (const ws of clients) {
    if (ws.readyState === WebSocket.OPEN) ws.send(json);
  }
}

// ══════════════════════════════════════════════════════════════════════════
//  COSTOS DE DIAMANTES POR REGALO
//  Si recibes un regalo que no está en esta lista, se usará data.diamondCount
// ══════════════════════════════════════════════════════════════════════════
const GIFT_COSTS = {
  'rose':           1,
  'rosa':           1,
  'like':           1,
  'gg':             1,
  'ice cream cone': 1,
  'finger heart':   5,
  'panda':          5,
  'perfume':       20,
  'diamond':       20,
  'heart me':     100,
  'confetti':     100,
};

// ══════════════════════════════════════════════════════════════════════════
//  CONEXIÓN TIKTOK LIVE
// ══════════════════════════════════════════════════════════════════════════
const connectionOptions = {
  processInitialData:    false,  // no procesar mensajes viejos al conectar
  enableExtendedGiftInfo: true,  // obtener nombre y costo del regalo
  enableWebsocketUpgrade: true,  // preferir WebSocket sobre polling
  requestPollingIntervalMs: 2000,
};

// Si pasaste un sessionId, lo agregamos a las opciones de conexión.
// Esto autentica la conexión con tu cuenta y evita el bloqueo regional.
if (sessionId) {
  connectionOptions.sessionId = sessionId;
}

const tiktokConnection = new WebcastPushConnection(tiktokUser, connectionOptions);

async function connect() {
  try {
    console.log(`\n🚀 Conectando a TikTok LIVE de ${tiktokUser}...`);
    const state = await tiktokConnection.connect();
    console.log(`✅ Conectado. Sala: ${state.roomId}`);
    console.log(`   Abre space-battle.html en el navegador\n`);
  } catch (err) {
    console.error(`\n❌ No se pudo conectar: ${err?.message ?? err}`);
    console.error('   ¿Estás en vivo ahora mismo? Reintentando en 30s...\n');
    setTimeout(connect, 30_000);
  }
}

// ── COMENTARIOS ────────────────────────────────────────────────────────────
tiktokConnection.on('chat', (data) => {
  const username = data.uniqueId;
  const text     = data.comment;
  console.log(`💬 ${username}: ${text}`);
  broadcast({ type: 'comment', user: username, text });
});

// ── LIKES ──────────────────────────────────────────────────────────────────
tiktokConnection.on('like', (data) => {
  const username = data.uniqueId;
  const count    = data.likeCount ?? 1;
  console.log(`❤️  ${username} × ${count}`);
  broadcast({ type: 'like', user: username, count });
});

// ── REGALOS ────────────────────────────────────────────────────────────────
// TikTok manda muchos eventos mientras dura una racha.
// Solo procesamos cuando la racha termina (repeatEnd: true) o es regalo puntual.
tiktokConnection.on('gift', (data) => {
  const username = data.uniqueId;
  const giftName = (data.giftName || '').toLowerCase();
  const inStreak = data.giftType === 1 && !data.repeatEnd;

  if (inStreak) return; // ignorar eventos intermedios de racha

  const repeat    = data.repeatCount ?? 1;
  const unitCost  = GIFT_COSTS[giftName] ?? data.diamondCount ?? 1;
  const totalCost = unitCost * repeat;

  console.log(`🎁  ${username}: ${data.giftName || 'regalo'} ×${repeat} (${totalCost}💎)`);
  broadcast({ type: 'gift', user: username, giftCost: totalCost, giftName: data.giftName || 'regalo' });
});

// ── DESCONEXIÓN / ERRORES ──────────────────────────────────────────────────
tiktokConnection.on('disconnected', () => {
  console.warn('\n⚠️  Desconectado de TikTok. Reintentando en 10s...');
  setTimeout(connect, 10_000);
});

tiktokConnection.on('error', (err) => {
  console.error(`\n🔴 Error: ${err?.message ?? err}`);
});

// ── ARRANCAR ───────────────────────────────────────────────────────────────
console.log(`\n╔══════════════════════════════════════╗`);
console.log(`  ⚔  SPACE BATTLE — Servidor`);
console.log(`  WebSocket en ws://localhost:${WS_PORT}`);
console.log(`╚══════════════════════════════════════╝`);

connect();