import express, { Request, Response } from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import {
    getFirebaseConfig,
    parseFirestoreFields,
    handleHealth,
    handleWebhookInfo,
    handleCreateRazorpayOrder,
    handleWebhookGet,
    handleWebhookPost,
    handleVerifyPayment,
    handleReconcilePayment,
    handleRazorpayCallback,
    handleYoutubeChannelVideos,
} from './lib/razorpayBackend';
import {
    handleUploadMedia,
    handleGetMedia,
    getUploadsDirectories,
} from './lib/mediaService';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Initialize upload directories on startup
getUploadsDirectories();

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());

// Capture rawBody buffer for HMAC SHA256 webhook signature verification (supports uploads up to 35MB)
app.use(express.json({
    limit: '35mb',
    verify: (req: any, _res, buf) => {
        req.rawBody = buf;
    },
}));

app.use(express.urlencoded({
    extended: true,
    limit: '35mb',
    verify: (req: any, _res, buf) => {
        req.rawBody = buf;
    },
}));

const webhookEndpoints = [
    '/api/razorpay-webhook',
    '/api/razorpay-webhook/',
    '/api/web-hook',
    '/api/web-hook/',
    '/api/webhook',
    '/api/webhook/',
];

app.get('/api/health', (req: Request, res: Response) => handleHealth(req, res));
app.get('/api/webhook-info', (req: Request, res: Response) => handleWebhookInfo(req, res));
app.post('/api/create-razorpay-order', (req: Request, res: Response) => handleCreateRazorpayOrder(req, res));
app.get(webhookEndpoints, (req: Request, res: Response) => handleWebhookGet(req, res));
app.post(webhookEndpoints, (req: Request, res: Response) => handleWebhookPost(req, res));
app.post('/api/verify-payment', (req: Request, res: Response) => handleVerifyPayment(req, res));
app.all('/api/razorpay-callback', (req: Request, res: Response) => handleRazorpayCallback(req, res));
app.post(['/api/reconcile-payment', '/reconcile-payment'], (req: Request, res: Response) => handleReconcilePayment(req, res));
app.get('/api/youtube-channel-videos', (req: Request, res: Response) => handleYoutubeChannelVideos(req, res));

// Dedicated original high-resolution media service
app.post('/api/upload-media', (req: Request, res: Response) => handleUploadMedia(req, res));
app.get(['/api/media/:filename', '/uploads/:filename'], (req: Request, res: Response) => handleGetMedia(req, res));

// -------------------------------------------------------------
// PWA MANIFEST & ANDROID DIGITAL ASSET LINKS
// -------------------------------------------------------------
app.get('/manifest.json', (_req: Request, res: Response) => {
    const prodPath = path.resolve(__dirname, 'dist', 'manifest.json');
    const devPath = path.resolve(__dirname, 'public', 'manifest.json');
    const filePath = process.env.NODE_ENV === 'production' && fs.existsSync(prodPath) ? prodPath : devPath;
    if (!fs.existsSync(filePath)) {
        return res.status(404).json({ error: 'manifest.json not found' });
    }
    res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    return res.sendFile(filePath);
});

app.get('/.well-known/assetlinks.json', async (_req: Request, res: Response) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');

    // 1. Check Firestore appConfig/pwaAssetLinks via REST API (instant updates from Super Admin)
    try {
        const fbConfig = getFirebaseConfig();
        if (fbConfig?.projectId && fbConfig?.apiKey) {
            const url = `https://firestore.googleapis.com/v1/projects/${fbConfig.projectId}/databases/(default)/documents/appConfig/pwaAssetLinks?key=${fbConfig.apiKey}`;
            const resp = await fetch(url);
            if (resp.ok) {
                const json = await resp.json();
                if (json?.fields) {
                    const data = parseFirestoreFields(json.fields);
                    if (typeof data.assetLinksJson === 'string' && data.assetLinksJson.trim()) {
                        const parsed = JSON.parse(data.assetLinksJson);
                        if (Array.isArray(parsed) && parsed.length > 0) {
                            return res.status(200).json(parsed);
                        }
                    }
                }
            }
        }
    } catch (e) {
        console.warn('[AssetLinks] Firestore REST lookup notice:', e);
    }

    // 2. Fallback to public/.well-known/assetlinks.json or dist/.well-known/assetlinks.json
    const prodPath = path.resolve(__dirname, 'dist', '.well-known', 'assetlinks.json');
    const devPath = path.resolve(__dirname, 'public', '.well-known', 'assetlinks.json');
    const filePath = process.env.NODE_ENV === 'production' && fs.existsSync(prodPath) ? prodPath : devPath;

    if (fs.existsSync(filePath)) {
        try {
            const raw = fs.readFileSync(filePath, 'utf8');
            return res.status(200).send(raw);
        } catch {
            // fallback below
        }
    }

    return res.status(200).json([]);
});

// -------------------------------------------------------------
// VITE DEV SERVER / STATIC ASSETS
// -------------------------------------------------------------
async function startServer() {
    if (process.env.NODE_ENV !== 'production') {
        const { createServer: createViteServer } = await import('vite');
        const vite = await createViteServer({
            server: { middlewareMode: true, hmr: false },
            appType: 'spa',
        });
        app.use(vite.middlewares);
    } else {
        const distPath = path.resolve(__dirname, 'dist');
        app.use(express.static(distPath, { dotfiles: 'allow' }));
        app.get('*', (_req, res) => {
            res.sendFile(path.resolve(distPath, 'index.html'));
        });
    }

    const host = process.env.HOST || '0.0.0.0';
    const portNum = Number(PORT) || 3000;
    const httpServer = app.listen(portNum, host, () => {
        console.log(`[SM Sports Server] Running on http://localhost:${portNum}`);
        console.log(`[Razorpay Webhook Endpoint] Ready at /api/razorpay-webhook`);
    });

    httpServer.on('error', (err: any) => {
        console.error('[SM Sports Server] HTTP server error:', err?.message || err);
    });
}

process.on('unhandledRejection', (reason) => {
    console.warn('[SM Sports Server] Unhandled promise rejection:', reason);
});

process.on('uncaughtException', (err: any) => {
    console.error('[SM Sports Server] Uncaught exception:', err?.message || err);
    if (err?.code === 'EADDRINUSE' || err?.code === 'EACCES') {
        process.exit(1);
    }
});

startServer().catch(err => {
    console.error('Failed to start server:', err);
});
