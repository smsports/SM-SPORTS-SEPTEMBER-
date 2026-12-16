import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import type { Request, Response } from 'express';
import { getFirebaseConfig, parseFirestoreFields } from './razorpayBackend.ts';

let mediaDirname = process.cwd();
try {
    if (typeof __dirname !== 'undefined' && __dirname) {
        mediaDirname = __dirname;
    } else if (typeof import.meta !== 'undefined' && import.meta?.url) {
        mediaDirname = path.dirname(fileURLToPath(import.meta.url));
    }
} catch {
    mediaDirname = process.cwd();
}

// Ensure writable uploads directories exist across local Node and Vercel (/tmp)
export function getUploadsDirectories(): string[] {
    const rootDir = path.resolve(mediaDirname, '..');
    const candidates = process.env.VERCEL
        ? ['/tmp/uploads']
        : [
              path.resolve(rootDir, 'public', 'uploads'),
              path.resolve(rootDir, 'dist', 'uploads'),
              path.resolve(rootDir, 'uploads'),
              '/tmp/uploads',
          ];

    const writable: string[] = [];
    for (const d of candidates) {
        try {
            if (!fs.existsSync(d)) {
                fs.mkdirSync(d, { recursive: true });
            }
            writable.push(d);
        } catch (_) {}
    }
    return writable;
}

const MIME_EXT_MAP: Record<string, string> = {
    'image/png': '.png',
    'image/jpeg': '.jpg',
    'image/jpg': '.jpg',
    'image/webp': '.webp',
    'image/gif': '.gif',
    'image/svg+xml': '.svg',
    'image/bmp': '.bmp',
    'image/avif': '.avif',
    'image/heic': '.heic',
    'image/heif': '.heif',
};

const EXT_MIME_MAP: Record<string, string> = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml',
    '.bmp': 'image/bmp',
    '.avif': 'image/avif',
    '.heic': 'image/heic',
    '.heif': 'image/heif',
};

function detectImageFormatFromBuffer(buf: Buffer): {
    mimeType: string | null;
    isHeif: boolean;
} {
    if (!buf || buf.length < 4) {
        return { mimeType: null, isHeif: false };
    }
    // JPEG (SOI + marker)
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
        return { mimeType: 'image/jpeg', isHeif: false };
    }
    // PNG
    if (
        buf.length >= 8 &&
        buf[0] === 0x89 &&
        buf[1] === 0x50 &&
        buf[2] === 0x4e &&
        buf[3] === 0x47 &&
        buf[4] === 0x0d &&
        buf[5] === 0x0a &&
        buf[6] === 0x1a &&
        buf[7] === 0x0a
    ) {
        return { mimeType: 'image/png', isHeif: false };
    }
    // GIF
    if (buf.length >= 6) {
        const head6 = buf.toString('ascii', 0, 6);
        if (head6 === 'GIF87a' || head6 === 'GIF89a') {
            return { mimeType: 'image/gif', isHeif: false };
        }
    }
    // WebP
    if (
        buf.length >= 12 &&
        buf.toString('ascii', 0, 4) === 'RIFF' &&
        buf.toString('ascii', 8, 12) === 'WEBP'
    ) {
        return { mimeType: 'image/webp', isHeif: false };
    }
    // ISO BMFF (HEIC / HEIF / AVIF)
    if (buf.length >= 12 && buf.toString('ascii', 4, 8) === 'ftyp') {
        const brandWindow = buf.toString('ascii', 8, Math.min(buf.length, 48)).toLowerCase();
        if (
            brandWindow.includes('heic') ||
            brandWindow.includes('heix') ||
            brandWindow.includes('hevc') ||
            brandWindow.includes('hevx') ||
            brandWindow.includes('mif1') ||
            brandWindow.includes('msf1')
        ) {
            return { mimeType: 'image/heic', isHeif: true };
        }
        if (brandWindow.includes('avif') || brandWindow.includes('avis')) {
            return { mimeType: 'image/avif', isHeif: false };
        }
    }
    // BMP
    if (buf[0] === 0x42 && buf[1] === 0x4d) {
        return { mimeType: 'image/bmp', isHeif: false };
    }
    // SVG
    const textHead = buf.toString('utf8', 0, Math.min(buf.length, 512)).trimStart().toLowerCase();
    if (textHead.startsWith('<svg') || (textHead.startsWith('<?xml') && textHead.includes('<svg'))) {
        return { mimeType: 'image/svg+xml', isHeif: false };
    }
    return { mimeType: null, isHeif: false };
}

// Warm-instance in-memory LRU cache (~32MB max) to avoid repeated disk/Firestore reads
const MAX_CACHE_ENTRIES = 60;
const MAX_CACHE_TOTAL_BYTES = 32 * 1024 * 1024;
const mediaMemoryCache = new Map<string, { buffer: Buffer; mimeType: string }>();
let mediaCacheTotalBytes = 0;

function getFromMemoryCache(key: string): { buffer: Buffer; mimeType: string } | null {
    const entry = mediaMemoryCache.get(key);
    if (!entry) return null;
    // Refresh LRU order
    mediaMemoryCache.delete(key);
    mediaMemoryCache.set(key, entry);
    return entry;
}

function setInMemoryCache(key: string, buffer: Buffer, mimeType: string): void {
    if (!buffer || buffer.length === 0 || buffer.length > 8 * 1024 * 1024) return;
    if (mediaMemoryCache.has(key)) {
        const prev = mediaMemoryCache.get(key)!;
        mediaCacheTotalBytes -= prev.buffer.length;
        mediaMemoryCache.delete(key);
    }
    while (
        mediaMemoryCache.size >= MAX_CACHE_ENTRIES ||
        mediaCacheTotalBytes + buffer.length > MAX_CACHE_TOTAL_BYTES
    ) {
        const oldestKey = mediaMemoryCache.keys().next().value;
        if (!oldestKey) break;
        const oldest = mediaMemoryCache.get(oldestKey)!;
        mediaCacheTotalBytes -= oldest.buffer.length;
        mediaMemoryCache.delete(oldestKey);
    }
    mediaMemoryCache.set(key, { buffer, mimeType });
    mediaCacheTotalBytes += buffer.length;
}

let sharpPromise: Promise<any> | null = null;
async function getSharp(): Promise<any | null> {
    if (!sharpPromise) {
        sharpPromise = import('sharp')
            .then((m) => m?.default || m || null)
            .catch(() => null);
    }
    return sharpPromise;
}

function normalizeWidthBucket(rawW: unknown): number | null {
    const n = Number(rawW);
    if (!Number.isFinite(n) || n <= 0) return null;
    if (n <= 240) return 240;
    if (n <= 360) return 360;
    if (n <= 480) return 480;
    if (n <= 960) return 960;
    return null;
}

const ALLOWED_PROXY_HOST_PATTERNS = [
    /^firebasestorage\.googleapis\.com$/i,
    /^storage\.googleapis\.com$/i,
    /\.googleusercontent\.com$/i,
    /\.firebasestorage\.app$/i,
    /^res\.cloudinary\.com$/i,
    /^i\.imgur\.com$/i,
];

function isAllowedProxyUrl(rawUrl: string): boolean {
    try {
        const parsed = new URL(rawUrl);
        if (parsed.protocol !== 'https:') return false;
        return ALLOWED_PROXY_HOST_PATTERNS.some((re) => re.test(parsed.hostname));
    } catch {
        return false;
    }
}

const pendingAssetLoads = new Map<string, Promise<{ buffer: Buffer; mimeType: string; fromThumb?: boolean; rateLimited?: boolean } | null>>();
let serverFirestoreQuotaCooldownUntil = 0;

function setImmutableMediaHeaders(res: any, mimeType: string) {
    if (typeof res.setHeader === 'function') {
        res.setHeader('Content-Type', mimeType);
        res.setHeader('Cache-Control', 'public, max-age=31536000, s-maxage=31536000, immutable');
        res.setHeader('CDN-Cache-Control', 'public, max-age=31536000, immutable');
        res.setHeader('Vercel-CDN-Cache-Control', 'public, max-age=31536000, immutable');
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Accept-Ranges', 'bytes');
    }
}

function sendMediaResponse(res: any, statusCode: number, buffer: Buffer, mimeType: string, isImmutable = true) {
    if (res.headersSent) return;
    if (typeof res.status === 'function') {
        res.status(statusCode);
    } else {
        res.statusCode = statusCode;
    }
    if (isImmutable) {
        setImmutableMediaHeaders(res, mimeType);
    } else if (typeof res.setHeader === 'function') {
        res.setHeader('Content-Type', mimeType);
        res.setHeader('Cache-Control', 'no-store');
    }
    if (typeof res.send === 'function') {
        try {
            res.send(buffer);
            return;
        } catch (_) {}
    }
    res.end(buffer);
}

function sendTextResponse(res: any, statusCode: number, message: string) {
    if (res.headersSent) return;
    if (typeof res.status === 'function') {
        res.status(statusCode);
    } else {
        res.statusCode = statusCode;
    }
    if (typeof res.send === 'function') {
        try {
            res.send(message);
            return;
        } catch (_) {}
    }
    if (typeof res.setHeader === 'function') {
        res.setHeader('Content-Type', 'text/plain');
    }
    res.end(message);
}

async function getAnonymousIdToken(apiKey: string): Promise<string | null> {
    if (!apiKey) return null;
    try {
        const resp = await fetch(
            `https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${apiKey}`,
            {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ returnSecureToken: true }),
            }
        );
        if (resp.ok) {
            const data = await resp.json();
            return data?.idToken || null;
        }
    } catch (_) {}
    return null;
}

/**
 * Persists an asset into Firestore collection `mediaAssets` via authenticated REST API
 * so that original binaries survive container restarts and work across Vercel + Node.
 */
async function backupAssetToFirestore(
    assetId: string,
    filename: string,
    mimeType: string,
    buffer: Buffer
): Promise<void> {
    try {
        const fbConfig = getFirebaseConfig();
        if (!fbConfig?.projectId || !fbConfig?.apiKey) return;

        const idToken = await getAnonymousIdToken(fbConfig.apiKey);
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (idToken) {
            headers['Authorization'] = `Bearer ${idToken}`;
        }

        const base64Data = buffer.toString('base64');
        const chunkSize = 550000;
        const totalChunks = Math.ceil(base64Data.length / chunkSize);

        const baseUrl = `https://firestore.googleapis.com/v1/projects/${fbConfig.projectId}/databases/(default)/documents/mediaAssets/${assetId}?key=${fbConfig.apiKey}`;

        // Generate an instant 360px thumbnail and 960px preview variant right inside the metadata doc
        let thumbDataUrl: string | undefined;
        let w960DataUrl: string | undefined;
        try {
            const sharp = await getSharp();
            if (sharp && buffer.length > 20 * 1024 && !mimeType.includes('svg') && !mimeType.includes('gif')) {
                const thumbBuf = await sharp(buffer, { failOn: 'none' })
                    .rotate()
                    .resize({ width: 360, height: 360, fit: 'inside', withoutEnlargement: true })
                    .jpeg({ quality: 80, progressive: true, mozjpeg: true })
                    .toBuffer();
                if (thumbBuf && thumbBuf.length > 0 && thumbBuf.length < 35 * 1024) {
                    thumbDataUrl = `data:image/jpeg;base64,${thumbBuf.toString('base64')}`;
                }

                const w960Buf = await sharp(buffer, { failOn: 'none' })
                    .rotate()
                    .resize({ width: 960, height: 960, fit: 'inside', withoutEnlargement: true })
                    .jpeg({ quality: 85, progressive: true, mozjpeg: true })
                    .toBuffer();
                if (w960Buf && w960Buf.length > 0 && w960Buf.length < 150 * 1024) {
                    w960DataUrl = `data:image/jpeg;base64,${w960Buf.toString('base64')}`;
                }
            }
        } catch (_) {}

        if (totalChunks <= 1) {
            const body = {
                fields: {
                    assetId: { stringValue: assetId },
                    filename: { stringValue: filename },
                    mimeType: { stringValue: mimeType },
                    size: { integerValue: String(buffer.length) },
                    totalChunks: { integerValue: '1' },
                    dataUrl: { stringValue: `data:${mimeType};base64,${base64Data}` },
                    ...(thumbDataUrl ? { thumbDataUrl: { stringValue: thumbDataUrl } } : {}),
                    ...(w960DataUrl ? { w960DataUrl: { stringValue: w960DataUrl } } : {}),
                    createdAt: { integerValue: String(Date.now()) },
                },
            };
            await fetch(baseUrl, {
                method: 'PATCH',
                headers,
                body: JSON.stringify(body),
            });
        } else {
            const metaBody = {
                fields: {
                    assetId: { stringValue: assetId },
                    filename: { stringValue: filename },
                    mimeType: { stringValue: mimeType },
                    size: { integerValue: String(buffer.length) },
                    totalChunks: { integerValue: String(totalChunks) },
                    ...(thumbDataUrl ? { thumbDataUrl: { stringValue: thumbDataUrl } } : {}),
                    ...(w960DataUrl ? { w960DataUrl: { stringValue: w960DataUrl } } : {}),
                    createdAt: { integerValue: String(Date.now()) },
                },
            };
            await fetch(baseUrl, {
                method: 'PATCH',
                headers,
                body: JSON.stringify(metaBody),
            });

            for (let i = 0; i < totalChunks; i++) {
                const chunkStr = base64Data.slice(i * chunkSize, (i + 1) * chunkSize);
                const chunkUrl = `https://firestore.googleapis.com/v1/projects/${fbConfig.projectId}/databases/(default)/documents/mediaAssets/${assetId}/chunks/chunk_${i}?key=${fbConfig.apiKey}`;
                await fetch(chunkUrl, {
                    method: 'PATCH',
                    headers,
                    body: JSON.stringify({
                        fields: {
                            index: { integerValue: String(i) },
                            data: { stringValue: chunkStr },
                        },
                    }),
                });
            }
        }
    } catch (err) {
        console.warn('[MediaService] Firestore backup notice:', err);
    }
}

/**
 * Checks whether asset exists in Firestore without downloading all chunk payloads (for HEAD requests).
 */
async function checkAssetMetadataInFirestore(assetId: string): Promise<{ mimeType: string } | null> {
    try {
        const fbConfig = getFirebaseConfig();
        if (!fbConfig?.projectId || !fbConfig?.apiKey) return null;

        const url = `https://firestore.googleapis.com/v1/projects/${fbConfig.projectId}/databases/(default)/documents/mediaAssets/${assetId}?mask.fieldPaths=mimeType&key=${fbConfig.apiKey}`;
        const resp = await fetch(url);
        if (!resp.ok) return null;
        const json = await resp.json();
        if (!json?.fields) return null;
        const data = parseFirestoreFields(json.fields);
        return { mimeType: data.mimeType || 'image/jpeg' };
    } catch (_) {
        return null;
    }
}

/**
 * Retrieves an asset (or embedded thumbDataUrl when preferThumb is true) from Firestore `mediaAssets`
 * with in-flight deduplication across concurrent requests.
 */
async function fetchAssetFromFirestore(
    assetId: string,
    preferThumb = false
): Promise<{ buffer: Buffer; mimeType: string; fromThumb?: boolean; rateLimited?: boolean } | null> {
    if (Date.now() < serverFirestoreQuotaCooldownUntil) {
        return { buffer: Buffer.alloc(0), mimeType: 'image/jpeg', rateLimited: true };
    }
    const loadKey = `${assetId}::${preferThumb ? 'thumb' : 'orig'}`;
    const existing = pendingAssetLoads.get(loadKey);
    if (existing) return existing;

    const promise = (async (): Promise<{ buffer: Buffer; mimeType: string; fromThumb?: boolean; rateLimited?: boolean } | null> => {
        try {
            const fbConfig = getFirebaseConfig();
            if (!fbConfig?.projectId || !fbConfig?.apiKey) return null;

            const url = `https://firestore.googleapis.com/v1/projects/${fbConfig.projectId}/databases/(default)/documents/mediaAssets/${assetId}?key=${fbConfig.apiKey}`;
            const resp = await fetch(url);
            if (resp.status === 429) {
                serverFirestoreQuotaCooldownUntil = Date.now() + 30_000;
                return { buffer: Buffer.alloc(0), mimeType: 'image/jpeg', rateLimited: true };
            }
            if (!resp.ok) return null;

            const json = await resp.json();
            if (!json?.fields) return null;

            const data = parseFirestoreFields(json.fields);
            const mimeType = data.mimeType || 'image/jpeg';

            // Instant fast-path: pre-generated w960 preview or thumbnail stored on main doc avoids downloading chunks!
            const fastDataUrl = (preferThumb ? data.thumbDataUrl : (data.w960DataUrl || data.thumbDataUrl)) || data.w960DataUrl;
            if (fastDataUrl && typeof fastDataUrl === 'string') {
                const commaIdx = fastDataUrl.indexOf(',');
                const b64 = commaIdx >= 0 ? fastDataUrl.slice(commaIdx + 1) : fastDataUrl;
                const tMime = fastDataUrl.match(/^data:([^;]+);/)?.[1] || 'image/jpeg';
                if (b64) {
                    return { buffer: Buffer.from(b64, 'base64'), mimeType: tMime, fromThumb: true };
                }
            }

            if (data.dataUrl && typeof data.dataUrl === 'string') {
                const commaIdx = data.dataUrl.indexOf(',');
                const b64 = commaIdx >= 0 ? data.dataUrl.slice(commaIdx + 1) : data.dataUrl;
                return { buffer: Buffer.from(b64, 'base64'), mimeType };
            }

            const totalChunks = Number(data.totalChunks) || 1;
            if (totalChunks > 1) {
                let chunkRateLimited = false;
                let chunkMissing = false;
                const chunkPromises = Array.from({ length: totalChunks }, (_, i) =>
                    fetch(
                        `https://firestore.googleapis.com/v1/projects/${fbConfig.projectId}/databases/(default)/documents/mediaAssets/${assetId}/chunks/chunk_${i}?key=${fbConfig.apiKey}`
                    )
                        .then(async (cResp) => {
                            if (cResp.status === 429) {
                                chunkRateLimited = true;
                                return '';
                            }
                            if (!cResp.ok) {
                                chunkMissing = true;
                                return '';
                            }
                            const cJson = await cResp.json();
                            const cData = parseFirestoreFields(cJson.fields || {});
                            const part = String(cData.data || '');
                            if (!part) chunkMissing = true;
                            return part;
                        })
                        .catch(() => {
                            chunkMissing = true;
                            return '';
                        })
                );
                const parts = await Promise.all(chunkPromises);
                if (chunkRateLimited) {
                    serverFirestoreQuotaCooldownUntil = Date.now() + 30_000;
                    return { buffer: Buffer.alloc(0), mimeType: 'image/jpeg', rateLimited: true };
                }
                if (chunkMissing || parts.some((p) => !p)) {
                    return null;
                }
                const fullB64 = parts.join('');
                if (fullB64.length > 0) {
                    return { buffer: Buffer.from(fullB64, 'base64'), mimeType };
                }
            }
        } catch (err) {
            console.warn('[MediaService] Firestore lookup notice:', err);
        } finally {
            pendingAssetLoads.delete(loadKey);
        }
        return null;
    })();

    pendingAssetLoads.set(loadKey, promise);
    return promise;
}

/**
 * Endpoint: POST /api/upload-media
 * Accepts image binary via JSON { assetId?, fileData, fileName, mimeType, auctionId, category }.
 */
export async function handleUploadMedia(req: Request, res: Response) {
    try {
        const { assetId: requestedAssetId, fileData, fileName, mimeType: userMimeType, category } = req.body || {};

        if (!fileData || typeof fileData !== 'string') {
            return res.status(400).json({ success: false, error: 'Missing fileData payload' });
        }

        let detectedMime = userMimeType || 'image/jpeg';
        let base64Content = fileData;

        if (fileData.startsWith('data:')) {
            const matches = fileData.match(/^data:([^;]+);base64,(.*)$/s);
            if (matches) {
                detectedMime = matches[1].toLowerCase();
                base64Content = matches[2];
            } else {
                const commaIdx = fileData.indexOf(',');
                if (commaIdx >= 0) {
                    base64Content = fileData.slice(commaIdx + 1);
                }
            }
        }

        const buffer = Buffer.from(base64Content, 'base64');
        if (buffer.length === 0) {
            return res.status(400).json({ success: false, error: 'Empty file buffer' });
        }

        let ext = MIME_EXT_MAP[detectedMime] || '.jpg';
        if (fileName && typeof fileName === 'string') {
            const rawExt = path.extname(fileName).toLowerCase();
            if (rawExt && EXT_MIME_MAP[rawExt]) {
                ext = rawExt;
                detectedMime = EXT_MIME_MAP[rawExt];
            }
        }
        const uploadedSig = detectImageFormatFromBuffer(buffer);
        if (uploadedSig.mimeType) {
            detectedMime = uploadedSig.mimeType;
            if (uploadedSig.isHeif && ext !== '.heic' && ext !== '.heif') {
                ext = '.heic';
            }
        }

        const sanitizedCategory = (category || 'banner').replace(/[^a-zA-Z0-9_-]/g, '_');
        const assetId =
            typeof requestedAssetId === 'string' && /^[a-zA-Z0-9_-]+$/.test(requestedAssetId)
                ? requestedAssetId
                : `${sanitizedCategory}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        const filename = `${assetId}${ext}`;

        const dirs = getUploadsDirectories();
        for (const dir of dirs) {
            try {
                fs.writeFileSync(path.join(dir, filename), buffer);
            } catch (wErr) {
                console.warn(`[MediaService] Disk write notice for ${dir}:`, wErr);
            }
        }

        setInMemoryCache(filename, buffer, detectedMime);

        // Only write backup from server if client didn't already supply an explicit assetId
        if (!requestedAssetId) {
            await backupAssetToFirestore(assetId, filename, detectedMime, buffer).catch(() => {});
        }

        const permanentUrl = `/api/media/${filename}`;

        return res.status(200).json({
            success: true,
            url: permanentUrl,
            filename,
            size: buffer.length,
            mimeType: detectedMime,
        });
    } catch (err: any) {
        console.error('[MediaService] Upload handler error:', err);
        return res.status(500).json({ success: false, error: err.message || 'Internal upload error' });
    }
}

/**
 * Endpoint: GET / HEAD /api/media/:filename
 * Optional query `?w=240|480|960` serves fast resized thumbnails for grids/avatars/cards,
 * while no `w` serves 100% original bytes. Both are cached in memory, /tmp, and Vercel CDN for 1 year.
 */
export async function handleGetMedia(req: Request, res: Response) {
    try {
        const paramFilename = req.params?.filename ?? (req.query as any)?.filename;
        const rawFilename = Array.isArray(paramFilename) ? paramFilename[0] : String(paramFilename || '');
        if (!rawFilename) {
            return res.status(400).send('Filename required');
        }

        const filename = path.basename(rawFilename);

        // Allowlisted CORS-safe external image proxy for Firebase Storage / Google image URLs
        if (filename === 'proxy') {
            const targetUrlRaw = (req.query as any)?.url;
            const targetUrl = Array.isArray(targetUrlRaw) ? targetUrlRaw[0] : String(targetUrlRaw || '');
            if (!targetUrl || !isAllowedProxyUrl(targetUrl)) {
                return res.status(400).send('Invalid or unsupported proxy URL');
            }
            const reqBucket = normalizeWidthBucket((req.query as any)?.w);
            const proxyCacheKey = `proxy::${reqBucket || 'orig'}::${targetUrl}`;
            const cachedProxy = getFromMemoryCache(proxyCacheKey);
            if (cachedProxy) {
                sendMediaResponse(res, 200, cachedProxy.buffer, cachedProxy.mimeType);
                return;
            }
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 7000);
            try {
                const upstream = await fetch(targetUrl, { signal: controller.signal });
                clearTimeout(timer);
                if (!upstream.ok) {
                    sendTextResponse(res, upstream.status, 'Upstream image unavailable');
                    return;
                }
                const ct = (upstream.headers.get('content-type') || 'image/jpeg').toLowerCase();
                if (!ct.startsWith('image/')) {
                    sendTextResponse(res, 415, 'Upstream did not return an image');
                    return;
                }
                let buf: Buffer = Buffer.from(await upstream.arrayBuffer());
                const proxySig = detectImageFormatFromBuffer(buf);
                let outMime = proxySig.mimeType || ct;
                const canResizeProxy =
                    Boolean(reqBucket) &&
                    buf.length > 24 * 1024 &&
                    !proxySig.isHeif &&
                    !outMime.includes('heic') &&
                    !outMime.includes('heif') &&
                    !outMime.includes('svg') &&
                    !outMime.includes('gif');
                if (canResizeProxy && reqBucket) {
                    try {
                        const sharp = await getSharp();
                        if (sharp) {
                            const meta = await sharp(buf, { failOn: 'none' }).metadata().catch(() => null);
                            const pipe = sharp(buf, { failOn: 'none' })
                                .rotate()
                                .resize({ width: reqBucket, height: reqBucket, fit: 'inside', withoutEnlargement: true });
                            if (meta?.hasAlpha && (outMime.includes('png') || outMime.includes('webp'))) {
                                buf = await pipe.png({ compressionLevel: 8, palette: true }).toBuffer();
                                outMime = 'image/png';
                            } else {
                                buf = await pipe.jpeg({ quality: 80, progressive: true, mozjpeg: true }).toBuffer();
                                outMime = 'image/jpeg';
                            }
                        }
                    } catch {}
                }
                setInMemoryCache(proxyCacheKey, buf, outMime);
                sendMediaResponse(res, 200, buf, outMime);
                return;
            } catch {
                clearTimeout(timer);
                sendTextResponse(res, 504, 'Proxy image timeout');
                return;
            }
        }

        const ext = path.extname(filename).toLowerCase();
        const defaultMimeType = EXT_MIME_MAP[ext] || 'image/jpeg';
        const isVectorOrAnimated = ext === '.svg' || ext === '.gif';
        const requestedBucket = isVectorOrAnimated ? null : normalizeWidthBucket((req.query as any)?.w);
        const variantKey = requestedBucket ? `${filename}__w${requestedBucket}` : filename;
        const variantDiskName = requestedBucket ? `thumb_w${requestedBucket}_${filename}` : filename;

        // Fast HEAD check without downloading chunks or streaming buffers
        if (req.method === 'HEAD') {
            const memHit = getFromMemoryCache(variantKey) || getFromMemoryCache(filename);
            if (memHit) {
                setImmutableMediaHeaders(res, memHit.mimeType || defaultMimeType);
                return res.status(200).end();
            }
            const dirs = getUploadsDirectories();
            for (const dir of dirs) {
                if (fs.existsSync(path.join(dir, filename))) {
                    setImmutableMediaHeaders(res, defaultMimeType);
                    return res.status(200).end();
                }
            }
            const assetId = path.parse(filename).name;
            const meta = await checkAssetMetadataInFirestore(assetId);
            if (meta) {
                setImmutableMediaHeaders(res, meta.mimeType || defaultMimeType);
                return res.status(200).end();
            }
            return res.status(404).end();
        }

        // 1. Check in-memory LRU cache first for exact requested variant
        const exactMemHit = getFromMemoryCache(variantKey);
        if (exactMemHit) {
            sendMediaResponse(res, 200, exactMemHit.buffer, exactMemHit.mimeType || defaultMimeType);
            return;
        }

        const dirs = getUploadsDirectories();

        // 2. If requesting a resized thumbnail, check disk cache for that exact variant first
        if (requestedBucket) {
            for (const dir of dirs) {
                const thumbPath = path.join(dir, variantDiskName);
                if (fs.existsSync(thumbPath)) {
                    const thumbBuf = fs.readFileSync(thumbPath);
                    const thumbMime = ext === '.png' ? 'image/png' : 'image/jpeg';
                    setInMemoryCache(variantKey, thumbBuf, thumbMime);
                    sendMediaResponse(res, 200, thumbBuf, thumbMime);
                    return;
                }
            }
        }

        // 3. Load original buffer (memory -> disk -> Firestore)
        let origBuffer: Buffer | null = null;
        let origMime = defaultMimeType;

        const origMem = getFromMemoryCache(filename);
        if (origMem) {
            origBuffer = origMem.buffer;
            origMime = origMem.mimeType || defaultMimeType;
        }

        if (!origBuffer) {
            for (const dir of dirs) {
                const candidatePath = path.join(dir, filename);
                if (fs.existsSync(candidatePath)) {
                    origBuffer = fs.readFileSync(candidatePath);
                    setInMemoryCache(filename, origBuffer, origMime);
                    break;
                }
            }
        }

        let loadedFromThumb = false;
        if (!origBuffer) {
            const assetId = path.parse(filename).name;
            const preferThumb = Boolean(requestedBucket && requestedBucket <= 480);
            const backup = await fetchAssetFromFirestore(assetId, preferThumb);
            if (backup?.rateLimited) {
                res.setHeader('Cache-Control', 'no-store');
                sendTextResponse(res, 503, 'Database quota temporarily exceeded');
                return;
            }
            if (backup && backup.buffer.length > 0) {
                origBuffer = backup.buffer;
                origMime = backup.mimeType || defaultMimeType;
                loadedFromThumb = Boolean(backup.fromThumb);
                if (loadedFromThumb) {
                    setInMemoryCache(variantKey, origBuffer, origMime);
                    for (const dir of dirs) {
                        try {
                            fs.writeFileSync(path.join(dir, variantDiskName), origBuffer);
                        } catch (_) {}
                    }
                } else {
                    setInMemoryCache(filename, origBuffer, origMime);
                    for (const dir of dirs) {
                        try {
                            fs.writeFileSync(path.join(dir, filename), origBuffer);
                        } catch (_) {}
                    }
                }
            }
        }

        if (!origBuffer || origBuffer.length === 0) {
            sendTextResponse(res, 404, 'Image not found');
            return;
        }

        // Always inspect actual magic bytes so HEIC photos with .jpg filenames never enter sharp/libheif
        const origSig = detectImageFormatFromBuffer(origBuffer);
        if (origSig.mimeType) {
            origMime = origSig.mimeType;
        }
        const canResizeOriginal =
            Boolean(requestedBucket) &&
            !loadedFromThumb &&
            origBuffer.length > 20 * 1024 &&
            !origSig.isHeif &&
            !origMime.includes('heic') &&
            !origMime.includes('heif') &&
            !origMime.includes('svg') &&
            !origMime.includes('gif');

        // 4. Resize on-the-fly if ?w= requested and sharp is available (skip if already pre-built thumbnail or HEIC)
        if (canResizeOriginal && requestedBucket) {
            try {
                const sharp = await getSharp();
                if (sharp) {
                    const pipeline = sharp(origBuffer, { failOn: 'none' }).rotate();
                    const meta = await pipeline.metadata().catch(() => null);
                    const needsResize =
                        !meta ||
                        (meta.width && meta.width > requestedBucket) ||
                        (meta.height && meta.height > requestedBucket) ||
                        origBuffer.length > 85 * 1024;

                    if (needsResize) {
                        const resizedPipeline = sharp(origBuffer, { failOn: 'none' })
                            .rotate()
                            .resize({
                                width: requestedBucket,
                                height: requestedBucket,
                                fit: 'inside',
                                withoutEnlargement: true,
                            });

                        let outBuf: Buffer;
                        let outMime: string;
                        if (meta?.hasAlpha && (origMime.includes('png') || origMime.includes('webp'))) {
                            outBuf = await resizedPipeline.png({ compressionLevel: 8, palette: true }).toBuffer();
                            outMime = 'image/png';
                        } else {
                            outBuf = await resizedPipeline.jpeg({ quality: 80, progressive: true, mozjpeg: true }).toBuffer();
                            outMime = 'image/jpeg';
                        }

                        if (outBuf && outBuf.length > 0 && outBuf.length < origBuffer.length) {
                            setInMemoryCache(variantKey, outBuf, outMime);
                            for (const dir of dirs) {
                                try {
                                    fs.writeFileSync(path.join(dir, variantDiskName), outBuf);
                                } catch (_) {}
                            }
                            sendMediaResponse(res, 200, outBuf, outMime);
                            return;
                        }
                    }
                }
            } catch {
                // Gracefully serve original buffer without raising native decoder logs
            }
        }

        const isImmutable = Boolean(origSig.mimeType);
        sendMediaResponse(res, 200, origBuffer, origMime, isImmutable);
        return;
    } catch (err: any) {
        console.error('[MediaService] Get media error:', err);
        sendTextResponse(res, 500, 'Error retrieving media');
        return;
    }
}
