const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const os = require('os');
const zlib = require('zlib');
const crypto = require('crypto');
const pino = require('pino');
const QRCode = require('qrcode');
const {
    default: makeWASocket,
    useMultiFileAuthState,
    fetchLatestBaileysVersion,
    makeCacheableSignalKeyStore,
    Browsers
} = require('@whiskeysockets/baileys');

const app = express();
const PORT = process.env.PORT || 7860;

const BOT_NAME = 'ᴵᴬᴹ ᴛʜᴇ᭄ᴋʜᴀɴ-ᴀɪ 🎭';
const OWNER_NAME = 'Afzaal Khan';
const CHANNEL_URL = 'https://whatsapp.com/channel/0029VaHJSUeC6Zvq89X23w2k';
const SESSION_PREFIX = 'KHAN';

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Track active pairing jobs for frontend polling (auto-cleaned after 4 mins)
const activeJobs = new Map();

function normalizePhone(input) {
    let digits = String(input || '').replace(/\D/g, '');
    if (digits.startsWith('00')) digits = digits.slice(2);
    if (digits.startsWith('03') && digits.length === 11) {
        digits = '92' + digits.slice(1);
    }
    return digits;
}

function safeRmDir(dir) {
    try {
        if (dir && fs.existsSync(dir)) {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    } catch (_) {}
}

function formatPairCode(code) {
    const clean = String(code || '').replace(/[^A-Za-z0-9]/g, '');
    if (clean.length === 8) return `${clean.slice(0, 4)}-${clean.slice(4)}`;
    return clean;
}

async function getWaVersion() {
    try {
        const { version } = await fetchLatestBaileysVersion();
        if (Array.isArray(version) && version.length === 3) return version;
    } catch (_) {}
    return [2, 3000, 1015901307];
}

async function startSessionJob({ mode, phone }) {
    const token = crypto.randomBytes(8).toString('hex');
    const tempDir = path.join(os.tmpdir(), `khan_sess_${token}`);
    fs.mkdirSync(tempDir, { recursive: true });

    const job = {
        token,
        mode,
        status: 'starting',
        code: null,
        qr: null,
        sessionId: null,
        dmSent: false,
        error: null,
        createdAt: Date.now()
    };
    activeJobs.set(token, job);

    const logger = pino({ level: 'silent' });
    let activeSock = null;
    let finished = false;
    let reconnectAttempts = 0;

    const cleanup = (finalStatus, errMsg = null) => {
        if (finished) return;
        finished = true;
        if (finalStatus) job.status = finalStatus;
        if (errMsg) job.error = errMsg;
        setTimeout(() => {
            try { activeSock?.ws?.close(); } catch (_) {}
            safeRmDir(tempDir);
        }, 5000);
        setTimeout(() => activeJobs.delete(token), 180000);
    };

    const timeoutId = setTimeout(() => {
        cleanup('expired', 'Session timeout (3 min). Dobara try karein.');
    }, 180000);

    const version = await getWaVersion();

    async function handleOpenSocket(sock) {
        if (finished) return;
        clearTimeout(timeoutId);
        job.status = 'sending';
        console.log(`[${token}] WhatsApp connected! Preparing Session ID...`);

        try {
            // Wait for creds.json & signal keys to flush completely
            await new Promise(r => setTimeout(r, 3000));
            const credsPath = path.join(tempDir, 'creds.json');
            if (!fs.existsSync(credsPath)) {
                throw new Error('creds.json not found');
            }
            const rawCreds = fs.readFileSync(credsPath);
            const compressed = zlib.gzipSync(rawCreds).toString('base64');
            const sessionId = `${SESSION_PREFIX}~${compressed}`;
            job.sessionId = sessionId;

            // Target user's own WhatsApp DM
            const rawJid = sock.user?.id || (phone ? `${phone}@s.whatsapp.net` : '');
            const cleanNum = rawJid.split(':')[0].split('@')[0].replace(/\D/g, '');
            const userJid = cleanNum ? `${cleanNum}@s.whatsapp.net` : null;

            if (userJid) {
                try {
                    const sentIdMsg = await sock.sendMessage(userJid, { text: sessionId });
                    await sock.sendMessage(userJid, {
                        text:
                            `✅ *SESSION ID GENERATED — ${BOT_NAME}*\n\n` +
                            `Upar wala *\`${SESSION_PREFIX}~...\`* message copy kar ke apni bot ki \`config.env\` (ya hosting panel ke \`SESSION_ID\` variable) mein paste kar dein.\n\n` +
                            `⚠️ *Security Warning:* Yeh Session ID kisi ke sath share na karein!\n` +
                            `📢 *Official Channel:* ${CHANNEL_URL}\n` +
                            `👑 *Owner:* ${OWNER_NAME}`
                    }, { quoted: sentIdMsg });
                    job.dmSent = true;
                    console.log(`[${token}] Session ID sent to DM: ${userJid}`);
                } catch (dmErr) {
                    console.log(`[${token}] DM send failed (available on web UI): ${dmErr.message}`);
                }
            }

            job.status = 'connected';
            cleanup('connected');
        } catch (e) {
            console.log(`[${token}] Session build error: ${e.message}`);
            cleanup('error', 'Session generate error: ' + e.message);
        }
    }

    async function connectSocket() {
        if (finished) return null;
        const { state, saveCreds } = await useMultiFileAuthState(tempDir);
        const sock = makeWASocket({
            version,
            logger,
            printQRInTerminal: false,
            browser: Browsers.ubuntu('Chrome'),
            auth: {
                creds: state.creds,
                keys: makeCacheableSignalKeyStore(state.keys, logger)
            },
            markOnlineOnConnect: false,
            syncFullHistory: false
        });
        activeSock = sock;

        sock.ev.on('creds.update', async () => {
            await saveCreds();
        });

        sock.ev.on('connection.update', async (update) => {
            const { connection, lastDisconnect, qr } = update;

            if (qr && mode === 'qr' && !finished) {
                try {
                    job.qr = await QRCode.toDataURL(qr, { width: 320, margin: 2 });
                    job.status = 'ready';
                } catch (_) {}
            }

            if (connection === 'open' && !finished) {
                await handleOpenSocket(sock);
            }

            if (connection === 'close' && !finished) {
                const statusCode = lastDisconnect?.error?.output?.statusCode;
                console.log(`[${token}] Socket closed with code:`, statusCode);

                if (statusCode === 401) {
                    clearTimeout(timeoutId);
                    cleanup('error', 'Pairing rejected ya expired. Dobara code generate karein.');
                    return;
                }

                // After pairing, WhatsApp restarts stream with 515 (or creds already registered)
                if ((statusCode === 515 || state.creds?.registered) && reconnectAttempts < 3) {
                    reconnectAttempts++;
                    console.log(`[${token}] Reconnecting after pairing (attempt ${reconnectAttempts})...`);
                    setTimeout(() => { connectSocket().catch(() => {}); }, 1000);
                }
            }
        });

        return sock;
    }

    try {
        const sock = await connectSocket();

        if (mode === 'pair') {
            await new Promise(r => setTimeout(r, 2000));
            if (sock && !sock.authState.creds.registered) {
                const rawCode = await sock.requestPairingCode(phone);
                job.code = formatPairCode(rawCode);
                job.status = 'ready';
                console.log(`[${token}] Pair code issued for +${phone}: ${job.code}`);
            }
        } else {
            for (let i = 0; i < 16 && !job.qr && !finished; i++) {
                await new Promise(r => setTimeout(r, 500));
            }
        }

        return job;
    } catch (e) {
        clearTimeout(timeoutId);
        cleanup('error', e.message || 'Pair code generate nahi ho saka.');
        return job;
    }
}

// ==================== API ROUTES ====================
app.get('/health', (req, res) => {
    res.status(200).json({
        status: 'ok',
        service: `${BOT_NAME} Session Generator`,
        uptimeSeconds: Math.floor(process.uptime()),
        activeJobs: activeJobs.size
    });
});

app.get('/api/pair', async (req, res) => {
    const phone = normalizePhone(req.query.number);
    if (!phone || phone.length < 10 || phone.length > 15) {
        return res.status(400).json({ error: 'Valid WhatsApp number dein (e.g. 923556159234 ya 03556159234).' });
    }
    const job = await startSessionJob({ mode: 'pair', phone });
    if (job.error || !job.code) {
        return res.status(500).json({ error: job.error || 'Pair code nahi ban saka. Dobara try karein.' });
    }
    return res.json({ token: job.token, code: job.code, status: job.status });
});

app.get('/api/qr', async (req, res) => {
    const job = await startSessionJob({ mode: 'qr', phone: '' });
    if (job.error || !job.qr) {
        return res.status(500).json({ error: job.error || 'QR code generate nahi ho saka. Dobara try karein.' });
    }
    return res.json({ token: job.token, qr: job.qr, status: job.status });
});

app.get('/api/status/:token', (req, res) => {
    const job = activeJobs.get(req.params.token);
    if (!job) return res.json({ status: 'expired' });
    return res.json({
        status: job.status,
        qr: job.qr || null,
        sessionId: job.sessionId || null,
        dmSent: !!job.dmSent,
        error: job.error || null
    });
});

app.listen(PORT, () => {
    console.log(`${BOT_NAME} Session Generator running on http://localhost:${PORT}`);
});
