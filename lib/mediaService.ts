import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { Request, Response } from 'express';
import { getFirebaseConfig, parseFirestoreFields } from './razorpayBackend';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Ensure persistent uploads directory exists in both development and production paths
export function getUploadsDirectories(): string[] {
    const rootDir = path.resolve(__dirname, '..');
    const dirs = [
        path.resolve(rootDir, 'public', 'uploads'),
        path.resolve(rootDir, 'dist', 'uploads'),
        path.resolve(rootDir, 'uploads'),
    ];
    for (const d of dirs) {
        try {
            if (!fs.existsSync(d)) {
                fs.mkdirSync(d, { recursive: true });
            }
        } catch (_) {}
    }
    return dirs;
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

/**
 * Persists an asset into Firestore collection `mediaAssets` via REST API so that even if
 * the server restarts or runs in an ephemeral container, the 100% original binary is safely retained.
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

        const base64Data = buffer.toString('base64');
        const chunkSize = 600000; // ~600 KB per chunk (well within Firestore 1MB doc limit)
        const totalChunks = Math.ceil(base64Data.length / chunkSize);

        const baseUrl = `https://firestore.googleapis.com/v1/projects/${fbConfig.projectId}/databases/(default)/documents/mediaAssets/${assetId}?key=${fbConfig.apiKey}`;

        if (totalChunks <= 1) {
            const body = {
                fields: {
                    assetId: { stringValue: assetId },
                    filename: { stringValue: filename },
                    mimeType: { stringValue: mimeType },
                    size: { integerValue: String(buffer.length) },
                    totalChunks: { integerValue: "1" },
                    dataUrl: { stringValue: `data:${mimeType};base64,${base64Data}` },
                    createdAt: { integerValue: String(Date.now()) },
                }
            };
            await fetch(baseUrl, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
            });
        } else {
            // Write parent metadata doc
            const metaBody = {
                fields: {
                    assetId: { stringValue: assetId },
                    filename: { stringValue: filename },
                    mimeType: { stringValue: mimeType },
                    size: { integerValue: String(buffer.length) },
                    totalChunks: { integerValue: String(totalChunks) },
                    createdAt: { integerValue: String(Date.now()) },
                }
            };
            await fetch(baseUrl, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(metaBody),
            });

            // Write chunks into subcollection
            for (let i = 0; i < totalChunks; i++) {
                const chunkStr = base64Data.slice(i * chunkSize, (i + 1) * chunkSize);
                const chunkUrl = `https://firestore.googleapis.com/v1/projects/${fbConfig.projectId}/databases/(default)/documents/mediaAssets/${assetId}/chunks/chunk_${i}?key=${fbConfig.apiKey}`;
                await fetch(chunkUrl, {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        fields: {
                            index: { integerValue: String(i) },
                            data: { stringValue: chunkStr }
                        }
                    }),
                });
            }
        }
    } catch (err) {
        console.warn('[MediaService] Firestore backup notice:', err);
    }
}

/**
 * Attempts to retrieve an asset from Firestore `mediaAssets` if it was not found on local disk.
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
            let fullB64 = '';
            for (let i = 0; i < totalChunks; i++) {
                const chunkUrl = `https://firestore.googleapis.com/v1/projects/${fbConfig.projectId}/databases/(default)/documents/mediaAssets/${assetId}/chunks/chunk_${i}?key=${fbConfig.apiKey}`;
                const cResp = await fetch(chunkUrl);
                if (cResp.ok) {
                    const cJson = await cResp.json();
                    const cData = parseFirestoreFields(cJson.fields || {});
                    fullB64 += (cData.data || '');
                }
            }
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
 * Accepts original uncompressed image binary up to 25MB via JSON { fileData, fileName, mimeType, auctionId, category }.
 * Preserves 100% of original bytes, exact resolution, and MIME type.
 */
export async function handleUploadMedia(req: Request, res: Response) {
    try {
        const { fileData, fileName, mimeType: userMimeType, auctionId, category } = req.body || {};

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

        // Determine extension
        let ext = MIME_EXT_MAP[detectedMime] || '.jpg';
        if (fileName && typeof fileName === 'string') {
            const rawExt = path.extname(fileName).toLowerCase();
            if (rawExt && EXT_MIME_MAP[rawExt]) {
                ext = rawExt;
                detectedMime = EXT_MIME_MAP[rawExt];
            }
        }

        const sanitizedCategory = (category || 'banner').replace(/[^a-zA-Z0-9_-]/g, '_');
        const assetId = `${sanitizedCategory}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        const filename = `${assetId}${ext}`;

        // Save to disk across all uploads directories
        const dirs = getUploadsDirectories();
        for (const dir of dirs) {
            try {
                fs.writeFileSync(path.join(dir, filename), buffer);
            } catch (wErr) {
                console.warn(`[MediaService] Disk write notice for ${dir}:`, wErr);
            }
        }

        // Asynchronously backup to Firestore in background without delaying HTTP response
        backupAssetToFirestore(assetId, filename, detectedMime, buffer).catch(() => {});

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
 * Falls back to Firestore if not found on current server disk.
 */
export async function handleGetMedia(req: Request, res: Response) {
    try {
        const paramFilename = req.params.filename;
        const rawFilename = Array.isArray(paramFilename) ? paramFilename[0] : (paramFilename || '');
        if (!rawFilename) {
            return res.status(400).send('Filename required');
        }

        // Basic path-traversal sanitization
        const filename = path.basename(rawFilename);
        const ext = path.extname(filename).toLowerCase();
        const mimeType = EXT_MIME_MAP[ext] || 'image/jpeg';

        // Check local disk directories
        const dirs = getUploadsDirectories();
        for (const dir of dirs) {
            const candidatePath = path.join(dir, filename);
            if (fs.existsSync(candidatePath)) {
                res.setHeader('Content-Type', mimeType);
                res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
                res.setHeader('Accept-Ranges', 'bytes');
                return res.sendFile(candidatePath);
            }
        }

        // If not found on local disk, attempt retrieval from Firestore mediaAssets backup
        const assetId = path.parse(filename).name;
        const backup = await fetchAssetFromFirestore(assetId);
        if (backup && backup.buffer.length > 0) {
            // Cache back to local disk for future instant hits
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
