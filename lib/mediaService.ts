import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { Request, Response } from 'express';
import { getFirebaseConfig, parseFirestoreFields } from './razorpayBackend';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Ensure writable uploads directories exist across local Node and Vercel (/tmp)
export function getUploadsDirectories(): string[] {
    const rootDir = path.resolve(__dirname, '..');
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
};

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
 * so that 100% original binaries survive container restarts and work across Vercel + Node.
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

        if (totalChunks <= 1) {
            const body = {
                fields: {
                    assetId: { stringValue: assetId },
                    filename: { stringValue: filename },
                    mimeType: { stringValue: mimeType },
                    size: { integerValue: String(buffer.length) },
                    totalChunks: { integerValue: '1' },
                    dataUrl: { stringValue: `data:${mimeType};base64,${base64Data}` },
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
 * Retrieves an original asset from Firestore `mediaAssets` if not found on local disk.
 */
async function fetchAssetFromFirestore(assetId: string): Promise<{ buffer: Buffer; mimeType: string } | null> {
    try {
        const fbConfig = getFirebaseConfig();
        if (!fbConfig?.projectId || !fbConfig?.apiKey) return null;

        const url = `https://firestore.googleapis.com/v1/projects/${fbConfig.projectId}/databases/(default)/documents/mediaAssets/${assetId}?key=${fbConfig.apiKey}`;
        const resp = await fetch(url);
        if (!resp.ok) return null;

        const json = await resp.json();
        if (!json?.fields) return null;

        const data = parseFirestoreFields(json.fields);
        const mimeType = data.mimeType || 'image/jpeg';

        if (data.dataUrl && typeof data.dataUrl === 'string') {
            const commaIdx = data.dataUrl.indexOf(',');
            const b64 = commaIdx >= 0 ? data.dataUrl.slice(commaIdx + 1) : data.dataUrl;
            return { buffer: Buffer.from(b64, 'base64'), mimeType };
        }

        const totalChunks = Number(data.totalChunks) || 1;
        if (totalChunks > 1) {
            const chunkPromises = Array.from({ length: totalChunks }, (_, i) =>
                fetch(
                    `https://firestore.googleapis.com/v1/projects/${fbConfig.projectId}/databases/(default)/documents/mediaAssets/${assetId}/chunks/chunk_${i}?key=${fbConfig.apiKey}`
                ).then(async (cResp) => {
                    if (!cResp.ok) return '';
                    const cJson = await cResp.json();
                    const cData = parseFirestoreFields(cJson.fields || {});
                    return String(cData.data || '');
                })
            );
            const parts = await Promise.all(chunkPromises);
            const fullB64 = parts.join('');
            if (fullB64.length > 0) {
                return { buffer: Buffer.from(fullB64, 'base64'), mimeType };
            }
        }
    } catch (err) {
        console.warn('[MediaService] Firestore lookup notice:', err);
    }
    return null;
}

/**
 * Endpoint: POST /api/upload-media
 * Accepts original uncompressed image binary via JSON { assetId?, fileData, fileName, mimeType, auctionId, category }.
 * Preserves 100% of original bytes, exact resolution, and MIME type.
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
 * Endpoint: GET /api/media/:filename
 * Serves the original uncompressed image with exact MIME type and 1-year immutable caching.
 * Falls back to Firestore mediaAssets if not found on current server disk.
 */
export async function handleGetMedia(req: Request, res: Response) {
    try {
        const paramFilename = req.params?.filename ?? (req.query as any)?.filename;
        const rawFilename = Array.isArray(paramFilename) ? paramFilename[0] : String(paramFilename || '');
        if (!rawFilename) {
            return res.status(400).send('Filename required');
        }

        const filename = path.basename(rawFilename);
        const ext = path.extname(filename).toLowerCase();
        const mimeType = EXT_MIME_MAP[ext] || 'image/jpeg';

        const dirs = getUploadsDirectories();
        for (const dir of dirs) {
            const candidatePath = path.join(dir, filename);
            if (fs.existsSync(candidatePath)) {
                const fileBuffer = fs.readFileSync(candidatePath);
                res.setHeader('Content-Type', mimeType);
                res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
                res.setHeader('Accept-Ranges', 'bytes');
                return res.status(200).send(fileBuffer);
            }
        }

        const assetId = path.parse(filename).name;
        const backup = await fetchAssetFromFirestore(assetId);
        if (backup && backup.buffer.length > 0) {
            for (const dir of dirs) {
                try {
                    fs.writeFileSync(path.join(dir, filename), backup.buffer);
                } catch (_) {}
            }

            res.setHeader('Content-Type', backup.mimeType || mimeType);
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
            res.setHeader('Accept-Ranges', 'bytes');
            return res.send(backup.buffer);
        }

        return res.status(404).send('Image not found');
    } catch (err: any) {
        console.error('[MediaService] Get media error:', err);
        return res.status(500).send('Error retrieving media');
    }
}
