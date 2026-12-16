import React, { useState, useEffect } from 'react';
import { db } from '../firebase';

// Global in-memory cache for resolved Blob ObjectURLs (session instant hit)
const resolvedMediaCache = new Map<string, string>();
const pendingResolutions = new Map<string, Promise<string | null>>();
// Compact DataURL cache specifically for fast repeated PDF/poster exports
const pdfImageDataCache = new Map<string, string>();
const pdfImageDimensions = new Map<string, { w: number; h: number }>();

const PROXY_HOST_RE = /^https:\/\/(firebasestorage\.googleapis\.com|storage\.googleapis\.com|[^/]+\.googleusercontent\.com|[^/]+\.firebasestorage\.app|res\.cloudinary\.com|i\.imgur\.com)\//i;

const CACHE_STORAGE_NAME = 'sm-media-cache-v2';
const MAX_CONCURRENT_MEDIA = 8;
const MAX_CONCURRENT_HEIC = 2;
let activeMediaTasks = 0;
let activeHeicTasks = 0;
const mediaTaskQueue: Array<() => void> = [];
const heicTaskQueue: Array<() => void> = [];
let firestoreQuotaCooldownUntil = 0;
let serverMediaQuotaCooldownUntil = 0;

function runWithMediaConcurrency<T>(fn: () => Promise<T>): Promise<T> {
    return new Promise((resolve, reject) => {
        const execute = () => {
            activeMediaTasks++;
            fn()
                .then(resolve, reject)
                .finally(() => {
                    activeMediaTasks--;
                    const next = mediaTaskQueue.shift();
                    if (next) next();
                });
        };
        if (activeMediaTasks < MAX_CONCURRENT_MEDIA) {
            execute();
        } else {
            mediaTaskQueue.push(execute);
        }
    });
}

function getPersistentCacheRequest(cacheKey: string): string {
    return `/__sm_media_cache__/${encodeURIComponent(cacheKey)}`;
}

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    return Promise.race([
        promise.finally(() => {
            if (timer !== undefined) clearTimeout(timer);
        }),
        new Promise<T>((resolve) => {
            timer = setTimeout(() => resolve(fallback), ms);
        }),
    ]);
}

async function isHeicBlob(blob: Blob): Promise<boolean> {
    if (!blob || blob.size < 12) return false;
    const t = (blob.type || '').toLowerCase();
    if (t.includes('heic') || t.includes('heif')) return true;
    try {
        const headBuf = await blob.slice(0, 48).arrayBuffer();
        const bytes = new Uint8Array(headBuf);
        if (bytes.length < 12) return false;
        const box = String.fromCharCode(bytes[4], bytes[5], bytes[6], bytes[7]);
        if (box !== 'ftyp') return false;
        let brands = '';
        for (let i = 8; i < bytes.length; i++) {
            brands += String.fromCharCode(bytes[i]);
        }
        const lower = brands.toLowerCase();
        return (
            lower.includes('heic') ||
            lower.includes('heix') ||
            lower.includes('hevc') ||
            lower.includes('hevx') ||
            lower.includes('mif1') ||
            lower.includes('msf1')
        );
    } catch {
        return false;
    }
}

function runWithHeicConcurrency<T>(fn: () => Promise<T>): Promise<T> {
    return new Promise((resolve, reject) => {
        const execute = () => {
            activeHeicTasks++;
            fn()
                .then(resolve, reject)
                .finally(() => {
                    activeHeicTasks--;
                    const next = heicTaskQueue.shift();
                    if (next) next();
                });
        };
        if (activeHeicTasks < MAX_CONCURRENT_HEIC) {
            execute();
        } else {
            heicTaskQueue.push(execute);
        }
    });
}

async function normalizeHeicBlobIfNeeded(blob: Blob): Promise<Blob | null> {
    if (!blob || blob.size === 0) return null;
    if (!(await isHeicBlob(blob))) return blob;
    return runWithHeicConcurrency(async () => {
        try {
            const mod = await import('heic2any');
            const heic2anyFn = (mod as any).default || mod;
            const converted = await withTimeout<Blob | Blob[] | null>(
                heic2anyFn({
                    blob,
                    toType: 'image/jpeg',
                    quality: 0.85,
                }),
                22000,
                null
            );
            const out = Array.isArray(converted) ? converted[0] : converted;
            return out && out.size > 0 ? out : null;
        } catch {
            return null;
        }
    });
}

async function evictMediaCache(cacheKey?: string | null, assetId?: string | null): Promise<void> {
    const keys = Array.from(
        new Set(
            [
                cacheKey,
                assetId,
                assetId ? `${assetId}__w360` : null,
                assetId ? `${assetId}__w480` : null,
            ].filter((k): k is string => Boolean(k))
        )
    );
    for (const k of keys) {
        resolvedMediaCache.delete(k);
    }
    if (typeof window !== 'undefined' && 'caches' in window && keys.length > 0) {
        try {
            const cache = await window.caches.open(CACHE_STORAGE_NAME);
            await Promise.all(keys.map((k) => cache.delete(getPersistentCacheRequest(k))));
        } catch {
            // ignore CacheStorage delete errors
        }
    }
}

async function readBlobFromCacheStorage(cacheKey: string): Promise<string | null> {
    if (typeof window === 'undefined' || !('caches' in window)) return null;
    try {
        return await withTimeout(
            (async () => {
                const cache = await window.caches.open(CACHE_STORAGE_NAME);
                const match = await cache.match(getPersistentCacheRequest(cacheKey));
                if (!match) return null;
                let blob = await match.blob();
                if (!blob || blob.size === 0) return null;
                if (await isHeicBlob(blob)) {
                    const converted = await normalizeHeicBlobIfNeeded(blob);
                    if (!converted) {
                        void cache.delete(getPersistentCacheRequest(cacheKey));
                        return null;
                    }
                    blob = converted;
                    void writeBlobToCacheStorage(cacheKey, blob, 'image/jpeg');
                }
                const objectUrl = URL.createObjectURL(blob);
                resolvedMediaCache.set(cacheKey, objectUrl);
                return objectUrl;
            })(),
            24000,
            null
        );
    } catch {
        return null;
    }
}

async function writeBlobToCacheStorage(cacheKey: string, blob: Blob, mimeType?: string): Promise<void> {
    if (typeof window === 'undefined' || !('caches' in window) || !blob || blob.size === 0) return;
    // Skip persisting massive >6MB raw binaries in CacheStorage to preserve mobile quota
    if (blob.size > 6 * 1024 * 1024) return;
    try {
        const cache = await window.caches.open(CACHE_STORAGE_NAME);
        const headers = new Headers();
        headers.set('Content-Type', mimeType || blob.type || 'image/jpeg');
        headers.set('Cache-Control', 'public, max-age=31536000, immutable');
        await cache.put(getPersistentCacheRequest(cacheKey), new Response(blob, { headers }));
    } catch {
        // Ignore CacheStorage quota or private-mode errors
    }
}

async function decodeBase64ToBlobNonBlocking(base64: string, mimeType: string): Promise<Blob | null> {
    const cleanB64 = base64.replace(/\s+/g, '');
    if (!cleanB64) return null;
    // Native C++ decoding via fetch(data:...) avoids blocking the JS main thread on large photos
    try {
        const resp = await fetch(`data:${mimeType};base64,${cleanB64}`);
        if (resp.ok) {
            const blob = await resp.blob();
            if (blob && blob.size > 0) return blob;
        }
    } catch {
        // Fallback below if CSP blocks fetch(data:)
    }
    try {
        const binaryString = atob(cleanB64);
        const len = binaryString.length;
        const bytes = new Uint8Array(len);
        for (let i = 0; i < len; i++) {
            bytes[i] = binaryString.charCodeAt(i);
        }
        return new Blob([bytes], { type: mimeType });
    } catch {
        return null;
    }
}

async function downscaleBlobIfOversized(blob: Blob, maxWidth: number): Promise<Blob> {
    if (!maxWidth || blob.size <= 140 * 1024) return blob;
    if (blob.type.includes('svg') || blob.type.includes('gif')) return blob;
    if (typeof document === 'undefined') return blob;
    try {
        let source: CanvasImageSource | null = null;
        let width = 0;
        let height = 0;
        let closeBmp: (() => void) | undefined;

        if ('createImageBitmap' in window) {
            try {
                const bmp = await createImageBitmap(blob);
                source = bmp;
                width = bmp.width;
                height = bmp.height;
                closeBmp = () => { try { bmp.close(); } catch {} };
            } catch {}
        }

        if (!source) {
            const objUrl = URL.createObjectURL(blob);
            try {
                const loaded = await new Promise<HTMLImageElement | null>((resolve) => {
                    const img = new Image();
                    const t = setTimeout(() => resolve(null), 4000);
                    img.onload = () => { clearTimeout(t); resolve(img); };
                    img.onerror = () => { clearTimeout(t); resolve(null); };
                    img.src = objUrl;
                });
                if (loaded) {
                    source = loaded;
                    width = loaded.naturalWidth || loaded.width;
                    height = loaded.naturalHeight || loaded.height;
                }
            } finally {
                URL.revokeObjectURL(objUrl);
            }
        }

        if (!source || width <= 0 || height <= 0) {
            closeBmp?.();
            return blob;
        }

        try {
            if (width <= maxWidth && height <= maxWidth && blob.size <= 220 * 1024) {
                return blob;
            }
            const scale = Math.min(1, maxWidth / Math.max(width, height));
            const targetW = Math.max(1, Math.round(width * scale));
            const targetH = Math.max(1, Math.round(height * scale));

            const canvas = document.createElement('canvas');
            canvas.width = targetW;
            canvas.height = targetH;
            const ctx = canvas.getContext('2d');
            if (!ctx) return blob;

            const isPng = blob.type.includes('png');
            if (!isPng) {
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(0, 0, targetW, targetH);
            }
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'medium';
            ctx.drawImage(source, 0, 0, targetW, targetH);

            const outType = isPng ? 'image/png' : 'image/jpeg';
            const outBlob = await new Promise<Blob | null>((resolve) =>
                canvas.toBlob((b) => resolve(b), outType, isPng ? undefined : 0.84)
            );
            return outBlob && outBlob.size > 0 && outBlob.size < blob.size ? outBlob : blob;
        } finally {
            closeBmp?.();
        }
    } catch {
        return blob;
    }
}

export function normalizeMediaUrl(url?: string | null): string {
    if (!url || typeof url !== 'string') return '';
    const clean = url.trim();
    if (clean.startsWith('/uploads/')) {
        return `/api/media/${clean.slice('/uploads/'.length)}`;
    }
    return clean;
}

export function extractMediaAssetId(src?: string | null): string | null {
    if (!src || typeof src !== 'string') return null;
    let clean = src.trim();
    if (clean.startsWith('media-asset://')) {
        clean = clean.slice('media-asset://'.length);
    } else if (clean.includes('/api/media/')) {
        clean = clean.split('/api/media/')[1] || '';
    } else if (clean.includes('/uploads/')) {
        clean = clean.split('/uploads/')[1] || '';
    } else {
        return null;
    }
    clean = clean.split('?')[0].split('#')[0];
    const lastDot = clean.lastIndexOf('.');
    return lastDot > 0 ? clean.slice(0, lastDot) : clean;
}

function shouldKeepOriginalResolution(src: string, assetId: string | null): boolean {
    const check = (assetId || src).toLowerCase();
    return (
        check.includes('banner') ||
        check.includes('poster') ||
        check.includes('popup') ||
        check.includes('showcase') ||
        check.includes('qr') ||
        check.endsWith('.svg') ||
        check.endsWith('.gif')
    );
}

function buildOptimizedMediaUrl(src: string, preferredWidth?: number): string {
    const clean = normalizeMediaUrl(src);
    if (!clean || !clean.includes('/api/media/') || !preferredWidth) return clean;
    if (clean.includes('?w=') || clean.includes('&w=')) return clean;
    const lower = clean.split('?')[0].toLowerCase();
    if (lower.endsWith('.svg') || lower.endsWith('.gif')) return clean;
    const sep = clean.includes('?') ? '&' : '?';
    return `${clean}${sep}w=${preferredWidth}`;
}

/**
 * Unqueued internal Firestore asset resolver (caller must hold concurrency slot or call via resolveMediaAssetFromFirestore).
 */
async function resolveMediaAssetFromFirestoreInternal(
    assetId: string,
    preferredWidth?: number,
    skipDiskCache = false
): Promise<string | null> {
    const cacheKey = preferredWidth ? `${assetId}__w${preferredWidth}` : assetId;
    try {
        if (!skipDiskCache) {
            const diskCached =
                (await readBlobFromCacheStorage(cacheKey)) ||
                (preferredWidth ? await readBlobFromCacheStorage(assetId) : null);
            if (diskCached) return diskCached;
        }

        if (Date.now() < firestoreQuotaCooldownUntil) {
            return null;
        }

        const docSnap = await withTimeout(
            db.collection('mediaAssets').doc(assetId).get(),
            6000,
            null
        );
        if (!docSnap || !docSnap.exists) return null;

        const data = docSnap.data() || {};
        const mimeType: string = data.mimeType || 'image/jpeg';

        let b64 = '';
        if (preferredWidth && preferredWidth <= 480 && typeof data.thumbDataUrl === 'string' && data.thumbDataUrl.length > 0) {
            const commaIdx = data.thumbDataUrl.indexOf(',');
            b64 = commaIdx >= 0 ? data.thumbDataUrl.slice(commaIdx + 1) : data.thumbDataUrl;
        } else if (typeof data.dataUrl === 'string' && data.dataUrl.length > 0) {
            const commaIdx = data.dataUrl.indexOf(',');
            b64 = commaIdx >= 0 ? data.dataUrl.slice(commaIdx + 1) : data.dataUrl;
        } else {
            const totalChunks = Number(data.totalChunks) || 1;
            const chunksSnap = await withTimeout(
                db.collection('mediaAssets').doc(assetId).collection('chunks').get(),
                6000,
                null
            );

            if (chunksSnap && !chunksSnap.empty) {
                const chunkItems: Array<{ index: number; data: string }> = [];
                chunksSnap.forEach((cDoc) => {
                    const cData = cDoc.data() || {};
                    chunkItems.push({
                        index: Number(cData.index) || 0,
                        data: String(cData.data || ''),
                    });
                });
                chunkItems.sort((a, b) => a.index - b.index);
                if (chunkItems.length >= totalChunks && chunkItems.every((c) => c.data.length > 0)) {
                    b64 = chunkItems.map((c) => c.data).join('');
                }
            } else if (totalChunks > 1) {
                const chunkDocs = await Promise.all(
                    Array.from({ length: totalChunks }, (_, i) =>
                        withTimeout(
                            db
                                .collection('mediaAssets')
                                .doc(assetId)
                                .collection('chunks')
                                .doc(`chunk_${i}`)
                                .get(),
                            5000,
                            null
                        )
                    )
                );
                const parts = chunkDocs.map((cDoc) => (cDoc && cDoc.exists ? String(cDoc.data()?.data || '') : ''));
                if (parts.length === totalChunks && parts.every((p) => p.length > 0)) {
                    b64 = parts.join('');
                }
            }
        }

        if (!b64) return null;

        let blob = await decodeBase64ToBlobNonBlocking(b64, mimeType);
        if (!blob) return null;

        blob = await normalizeHeicBlobIfNeeded(blob);
        if (!blob) return null;

        if (preferredWidth) {
            blob = await downscaleBlobIfOversized(blob, preferredWidth);
        }

        const objectUrl = URL.createObjectURL(blob);
        resolvedMediaCache.set(cacheKey, objectUrl);
        if (!preferredWidth) {
            resolvedMediaCache.set(assetId, objectUrl);
        }
        void writeBlobToCacheStorage(cacheKey, blob, blob.type || mimeType);
        return objectUrl;
    } catch (err: any) {
        const msg = String(err?.message || err || '');
        if (err?.code === 'resource-exhausted' || msg.includes('Quota exceeded') || msg.includes('RESOURCE_EXHAUSTED')) {
            firestoreQuotaCooldownUntil = Date.now() + 60_000;
        }
        console.warn('[MediaImage] Firestore resolution notice for', assetId, err);
        return null;
    }
}

export async function resolveMediaAssetFromFirestore(
    assetId: string,
    preferredWidth?: number
): Promise<string | null> {
    if (!assetId) return null;

    const cacheKey = preferredWidth ? `${assetId}__w${preferredWidth}` : assetId;
    const cached = resolvedMediaCache.get(cacheKey) || resolvedMediaCache.get(assetId);
    if (cached) return cached;

    const existingPromise = pendingResolutions.get(cacheKey);
    if (existingPromise) return existingPromise;

    const task = runWithMediaConcurrency(async (): Promise<string | null> => {
        try {
            return await resolveMediaAssetFromFirestoreInternal(assetId, preferredWidth);
        } finally {
            pendingResolutions.delete(cacheKey);
        }
    });

    pendingResolutions.set(cacheKey, task);
    return task;
}

/**
 * Resolves a media URL (/api/media/*, /uploads/*, media-asset://*, or https://*)
 * to a fast local Blob URL using Memory -> CacheStorage -> Single GET -> Firestore fallback.
 * Never makes redundant HEAD + GET double requests or re-entrant concurrency deadlocks.
 */
export async function resolveMediaSrc(
    src?: string | null,
    options?: { preferredWidth?: number; timeoutMs?: number }
): Promise<string> {
    if (!src || typeof src !== 'string') return '';
    const normalized = normalizeMediaUrl(src);
    if (normalized.startsWith('data:') || normalized.startsWith('blob:')) return normalized;

    const preferredWidth = options?.preferredWidth;
    const fetchTimeoutMs = options?.timeoutMs ?? 6000;
    const assetId = extractMediaAssetId(normalized);
    const cacheKey = assetId
        ? preferredWidth
            ? `${assetId}__w${preferredWidth}`
            : assetId
        : `url:${normalized}`;

    const memCached =
        resolvedMediaCache.get(cacheKey) ||
        (assetId
            ? resolvedMediaCache.get(`${assetId}__w360`) ||
              resolvedMediaCache.get(`${assetId}__w480`) ||
              resolvedMediaCache.get(assetId)
            : undefined);
    if (memCached) return memCached;

    const existingPromise = pendingResolutions.get(cacheKey);
    if (existingPromise) {
        return (await existingPromise) || src;
    }

    const task = runWithMediaConcurrency(async (): Promise<string | null> => {
        try {
            const diskCached =
                (await readBlobFromCacheStorage(cacheKey)) ||
                (assetId
                    ? (await readBlobFromCacheStorage(`${assetId}__w360`)) ||
                      (await readBlobFromCacheStorage(`${assetId}__w480`)) ||
                      (await readBlobFromCacheStorage(assetId))
                    : null);
            if (diskCached) return diskCached;

            if (!src.startsWith('media-asset://')) {
                const fetchUrl =
                    assetId && preferredWidth && !shouldKeepOriginalResolution(src, assetId)
                        ? buildOptimizedMediaUrl(src, preferredWidth)
                        : src;

                const tryFetchAsObjUrl = async (targetUrl: string): Promise<string | null> => {
                    if (targetUrl.includes('/api/media/') && Date.now() < serverMediaQuotaCooldownUntil) {
                        return null;
                    }
                    const controller = new AbortController();
                    const timer = setTimeout(() => controller.abort(), fetchTimeoutMs);
                    try {
                        const resp = await fetch(targetUrl, {
                            method: 'GET',
                            cache: 'force-cache',
                            signal: controller.signal,
                        });
                        clearTimeout(timer);
                        if (resp.status === 503 || resp.status === 429) {
                            if (targetUrl.includes('/api/media/')) {
                                serverMediaQuotaCooldownUntil = Date.now() + 25_000;
                            }
                            return null;
                        }
                        if (resp.ok) {
                            const ct = (resp.headers.get('content-type') || '').toLowerCase();
                            if (!ct.includes('text/html') && !ct.includes('application/json')) {
                                let blob: Blob | null = await resp.blob();
                                if (blob && blob.size > 0) {
                                    blob = await normalizeHeicBlobIfNeeded(blob);
                                    if (!blob) return null;
                                    if (preferredWidth) {
                                        blob = await downscaleBlobIfOversized(blob, preferredWidth);
                                    }
                                    const objUrl = URL.createObjectURL(blob);
                                    resolvedMediaCache.set(cacheKey, objUrl);
                                    void writeBlobToCacheStorage(cacheKey, blob, blob.type || ct);
                                    return objUrl;
                                }
                            }
                        }
                    } catch {
                        clearTimeout(timer);
                    }
                    return null;
                };

                const directHit = await tryFetchAsObjUrl(fetchUrl);
                if (directHit) return directHit;

                // If external HTTPS URL failed direct CORS fetch, retry via same-origin allowlisted proxy
                if (PROXY_HOST_RE.test(src)) {
                    const proxyUrl = `/api/media/proxy?url=${encodeURIComponent(src)}${preferredWidth ? `&w=${preferredWidth}` : ''}`;
                    const proxyHit = await tryFetchAsObjUrl(proxyUrl);
                    if (proxyHit) return proxyHit;
                }
            }

            if (assetId) {
                return await resolveMediaAssetFromFirestoreInternal(assetId, preferredWidth, true);
            }
            return null;
        } finally {
            pendingResolutions.delete(cacheKey);
        }
    });

    pendingResolutions.set(cacheKey, task);
    const resolved = await task;
    return resolved || src;
}

/**
 * Returns inline CSS sizing so an image fits proportionally inside a PDF frame (mm)
 * without ever stretching or cropping faces, even when margin space remains on the sides.
 */
export function getPdfFittedImageStyle(
    srcOrDataUrl: string | undefined | null,
    boxWidthMm: number,
    boxHeightMm: number
): string {
    if (srcOrDataUrl) {
        const dims = pdfImageDimensions.get(srcOrDataUrl);
        if (dims && dims.w > 0 && dims.h > 0) {
            const scale = Math.min(boxWidthMm / dims.w, boxHeightMm / dims.h);
            const drawW = Math.max(1, Number((dims.w * scale).toFixed(2)));
            const drawH = Math.max(1, Number((dims.h * scale).toFixed(2)));
            return `width: ${drawW}mm; height: ${drawH}mm; display: block; flex-shrink: 0;`;
        }
    }
    return 'max-width: 100%; max-height: 100%; width: auto; height: auto; display: block;';
}

/**
 * Preloads and converts an array of image URLs into lightweight, PDF-ready data URLs
 * in bounded parallel batches (default 6 concurrent), recording natural dimensions so PDF
 * frames fit images proportionally without stretching.
 */
export async function preloadImagesForPdf(
    urls: Array<string | undefined | null>,
    options?: {
        maxDim?: number;
        concurrency?: number;
        isCancelled?: () => boolean;
        onProgress?: (completed: number, total: number) => void;
    }
): Promise<Map<string, string>> {
    const maxDim = options?.maxDim ?? 360;
    const concurrency = Math.max(1, options?.concurrency ?? 6);
    const uniqueUrls = Array.from(
        new Set(urls.filter((u): u is string => typeof u === 'string' && u.trim().length > 0))
    );

    const results = new Map<string, string>();
    if (uniqueUrls.length === 0) return results;

    let completed = 0;
    let cursor = 0;
    options?.onProgress?.(0, uniqueUrls.length);

    const convertSingleToCompactDataUrl = async (rawUrl: string): Promise<string | null> => {
        const pdfKey = `${maxDim}::${rawUrl}`;
        const cachedPdfData = pdfImageDataCache.get(pdfKey);
        if (cachedPdfData && pdfImageDimensions.has(cachedPdfData)) {
            return cachedPdfData;
        }

        const resolvedUrl =
            rawUrl.startsWith('data:image/') || rawUrl.startsWith('blob:')
                ? rawUrl
                : await resolveMediaSrc(rawUrl, {
                      preferredWidth: maxDim,
                      timeoutMs: 6500,
                  });
        if (!resolvedUrl) return null;

        const dataUrl = await new Promise<string | null>((resolve) => {
            const img = new Image();
            if (!resolvedUrl.startsWith('blob:') && !resolvedUrl.startsWith('data:')) {
                img.crossOrigin = 'anonymous';
            }
            const timer = setTimeout(() => resolve(null), 5000);

            img.onload = () => {
                clearTimeout(timer);
                try {
                    const natW = img.naturalWidth || img.width || maxDim;
                    const natH = img.naturalHeight || img.height || maxDim;

                    // Keep compact already-small inline data URLs intact while recording exact natural aspect ratio
                    if (resolvedUrl.startsWith('data:image/') && resolvedUrl.length <= 160_000) {
                        pdfImageDimensions.set(resolvedUrl, { w: natW, h: natH });
                        pdfImageDimensions.set(rawUrl, { w: natW, h: natH });
                        resolve(resolvedUrl);
                        return;
                    }

                    const ratio = Math.min(1, maxDim / Math.max(natW, natH));
                    const targetW = Math.max(1, Math.round(natW * ratio));
                    const targetH = Math.max(1, Math.round(natH * ratio));

                    const canvas = document.createElement('canvas');
                    canvas.width = targetW;
                    canvas.height = targetH;
                    const ctx = canvas.getContext('2d');
                    if (!ctx) {
                        resolve(null);
                        return;
                    }
                    const lowerUrl = rawUrl.split('?')[0].toLowerCase();
                    const preserveAlpha = lowerUrl.endsWith('.png') || lowerUrl.endsWith('.webp') || rawUrl.startsWith('data:image/png');
                    if (!preserveAlpha) {
                        ctx.fillStyle = '#ffffff';
                        ctx.fillRect(0, 0, targetW, targetH);
                    }
                    ctx.imageSmoothingEnabled = true;
                    ctx.imageSmoothingQuality = 'medium';
                    ctx.drawImage(img, 0, 0, targetW, targetH);

                    const out = preserveAlpha
                        ? canvas.toDataURL('image/png')
                        : canvas.toDataURL('image/jpeg', 0.84);
                    pdfImageDimensions.set(out, { w: targetW, h: targetH });
                    pdfImageDimensions.set(rawUrl, { w: targetW, h: targetH });
                    resolve(out);
                } catch {
                    resolve(null);
                }
            };

            img.onerror = () => {
                clearTimeout(timer);
                resolve(null);
            };

            img.src = resolvedUrl;
        });

        if (dataUrl) {
            if (pdfImageDataCache.size > 400) {
                const firstKey = pdfImageDataCache.keys().next().value;
                if (firstKey) pdfImageDataCache.delete(firstKey);
            }
            pdfImageDataCache.set(pdfKey, dataUrl);
        }
        return dataUrl;
    };

    const worker = async () => {
        while (cursor < uniqueUrls.length) {
            if (options?.isCancelled?.()) return;
            const idx = cursor++;
            const url = uniqueUrls[idx];
            try {
                const compact = await withTimeout(convertSingleToCompactDataUrl(url), 14500, null);
                if (compact) {
                    results.set(url, compact);
                }
            } catch {
                // Skip broken image cleanly
            } finally {
                completed++;
                options?.onProgress?.(completed, uniqueUrls.length);
            }
        }
    };

    const workerCount = Math.min(concurrency, uniqueUrls.length);
    await Promise.all(Array.from({ length: workerCount }, () => worker()));
    return results;
}

interface MediaImageProps extends React.ImgHTMLAttributes<HTMLImageElement> {
    src?: string | null;
    fallbackSrc?: string | null;
    fallbackElement?: React.ReactNode;
    highRes?: boolean;
}

/**
 * Renders images seamlessly across Vercel CDN, Express servers, CacheStorage, and Firestore mediaAssets.
 * Uses crisp 360px thumbnails (?w=360) for avatars/cards and persistent disk caching for instant reloads.
 */
export const MediaImage: React.FC<MediaImageProps> = ({
    src,
    fallbackSrc,
    fallbackElement,
    highRes = false,
    onError,
    style,
    loading = 'lazy',
    decoding = 'async',
    referrerPolicy = 'no-referrer',
    ...rest
}) => {
    const normalizedSrc = normalizeMediaUrl(src);
    const assetId = extractMediaAssetId(normalizedSrc);
    const keepOrig = highRes || !normalizedSrc || shouldKeepOriginalResolution(normalizedSrc, assetId);
    const preferredWidth = keepOrig ? (highRes && !shouldKeepOriginalResolution(normalizedSrc, assetId) ? 960 : undefined) : 360;
    const cacheKey = assetId ? (preferredWidth ? `${assetId}__w${preferredWidth}` : assetId) : null;
    const cachedInit = cacheKey
        ? resolvedMediaCache.get(cacheKey) ||
          resolvedMediaCache.get(`${assetId}__w360`) ||
          resolvedMediaCache.get(`${assetId}__w480`) ||
          resolvedMediaCache.get(assetId!)
        : null;

    const getOptimizedExternalOrMediaSrc = (rawUrl: string, prefW?: number): string => {
        const norm = normalizeMediaUrl(rawUrl);
        if (assetId && prefW && norm.includes('/api/media/')) {
            return buildOptimizedMediaUrl(norm, prefW);
        }
        if (prefW && PROXY_HOST_RE.test(norm)) {
            return `/api/media/proxy?url=${encodeURIComponent(norm)}&w=${prefW}`;
        }
        return norm;
    };

    const getInitialSrc = (): string | undefined => {
        if (!normalizedSrc) return fallbackSrc || undefined;
        if (cachedInit) return cachedInit;
        if (normalizedSrc.startsWith('media-asset://')) return undefined;
        return getOptimizedExternalOrMediaSrc(normalizedSrc, preferredWidth);
    };

    const [effectiveSrc, setEffectiveSrc] = useState<string | undefined>(getInitialSrc);
    const [triedFirestore, setTriedFirestore] = useState<boolean>(false);
    const [triedDirectFallback, setTriedDirectFallback] = useState<boolean>(false);
    const [triedUnresized, setTriedUnresized] = useState<boolean>(false);
    const [triedResolveMedia, setTriedResolveMedia] = useState<boolean>(false);
    const [isRecovering, setIsRecovering] = useState<boolean>(false);
    const [loadFailed, setLoadFailed] = useState<boolean>(false);

    useEffect(() => {
        let cancelled = false;
        const currNorm = normalizeMediaUrl(src);
        const currAssetId = extractMediaAssetId(currNorm);
        const currKeepOrig = highRes || !currNorm || shouldKeepOriginalResolution(currNorm, currAssetId);
        const currPrefW = currKeepOrig ? undefined : 360;
        const currCacheKey = currAssetId
            ? currPrefW
                ? `${currAssetId}__w${currPrefW}`
                : currAssetId
            : null;

        setTriedDirectFallback(false);
        setTriedUnresized(false);
        setTriedResolveMedia(false);
        setIsRecovering(false);
        setLoadFailed(false);

        if (!currNorm) {
            setEffectiveSrc(fallbackSrc || undefined);
            setTriedFirestore(false);
            return;
        }

        if (currAssetId && currCacheKey) {
            const memHit =
                resolvedMediaCache.get(currCacheKey) ||
                resolvedMediaCache.get(currAssetId) ||
                resolvedMediaCache.get(`${currAssetId}__w360`) ||
                resolvedMediaCache.get(`${currAssetId}__w480`);
            if (memHit) {
                setEffectiveSrc(memHit);
                setTriedFirestore(false);
                return;
            }

            if (currNorm.startsWith('media-asset://')) {
                setTriedFirestore(true);
                setIsRecovering(true);
                resolveMediaAssetFromFirestore(currAssetId, currPrefW).then((resolved) => {
                    if (!cancelled) {
                        setIsRecovering(false);
                        if (resolved || fallbackSrc) {
                            setEffectiveSrc(resolved || fallbackSrc || undefined);
                        } else {
                            setEffectiveSrc(undefined);
                            setLoadFailed(true);
                        }
                    }
                });
                return () => {
                    cancelled = true;
                };
            }

            // Check persistent CacheStorage silently so previously recovered/HEIC images render instantaneously
            void (async () => {
                const diskHit =
                    (await readBlobFromCacheStorage(currCacheKey)) ||
                    (currPrefW ? await readBlobFromCacheStorage(currAssetId) : await readBlobFromCacheStorage(`${currAssetId}__w360`)) ||
                    (await readBlobFromCacheStorage(`${currAssetId}__w480`));
                if (!cancelled && diskHit) {
                    setIsRecovering(false);
                    setLoadFailed(false);
                    setEffectiveSrc(diskHit);
                }
            })();

            setEffectiveSrc(
                currPrefW && currNorm.includes('/api/media/')
                    ? buildOptimizedMediaUrl(currNorm, currPrefW)
                    : currNorm
            );
            setTriedFirestore(false);
            return () => {
                cancelled = true;
            };
        }

        setEffectiveSrc(
            currPrefW && PROXY_HOST_RE.test(currNorm)
                ? `/api/media/proxy?url=${encodeURIComponent(currNorm)}&w=${currPrefW}`
                : currNorm
        );
        setTriedFirestore(false);
        return () => {
            cancelled = true;
        };
    }, [src, fallbackSrc, highRes]);

    const handleError = async (e: React.SyntheticEvent<HTMLImageElement, Event>) => {
        const currNorm = normalizeMediaUrl(src);
        const currAssetId = extractMediaAssetId(currNorm);
        const currKeepOrig = highRes || !currNorm || shouldKeepOriginalResolution(currNorm, currAssetId);
        const currPrefW = currKeepOrig ? undefined : 360;
        const currCacheKey = currAssetId ? (currPrefW ? `${currAssetId}__w${currPrefW}` : currAssetId) : null;

        // 0. If a cached blob: URL failed to decode, purge it so recovery never loops on corrupt cache
        if (effectiveSrc?.startsWith('blob:')) {
            await evictMediaCache(currCacheKey, currAssetId);
        }

        // 1. If external proxy failed, try original direct external URL
        if (currNorm && !triedDirectFallback && effectiveSrc?.startsWith('/api/media/proxy')) {
            setTriedDirectFallback(true);
            setEffectiveSrc(currNorm);
            return;
        }

        setIsRecovering(true);

        // 2. Fetch, normalize HEIC -> JPEG in-browser if needed, and cache as ObjectURL before extra retries
        if (currNorm && !triedResolveMedia && !currNorm.startsWith('data:') && !currNorm.startsWith('blob:')) {
            setTriedResolveMedia(true);
            const resolved = await resolveMediaSrc(currNorm, { preferredWidth: currPrefW, timeoutMs: 8500 });
            if (resolved && (resolved.startsWith('blob:') || resolved.startsWith('data:')) && resolved !== effectiveSrc) {
                setIsRecovering(false);
                setEffectiveSrc(resolved);
                setTriedFirestore(true);
                return;
            }
        }

        // 3. If resized ?w=360 media URL failed (and server isn't in quota cooldown), try original /api/media/ URL
        const serverInCooldown = Boolean(currNorm?.includes('/api/media/') && Date.now() < serverMediaQuotaCooldownUntil);
        if (currNorm && !triedUnresized && !serverInCooldown && effectiveSrc && effectiveSrc.includes('?w=')) {
            setTriedUnresized(true);
            setIsRecovering(false);
            setEffectiveSrc(currNorm);
            return;
        }

        // 4. Check CacheStorage (including cached 360/480 thumbnails if highRes original failed!)
        if (currAssetId) {
            const diskFallback =
                (await readBlobFromCacheStorage(currAssetId)) ||
                (await readBlobFromCacheStorage(`${currAssetId}__w360`)) ||
                (await readBlobFromCacheStorage(`${currAssetId}__w480`));
            if (diskFallback && diskFallback !== effectiveSrc) {
                setIsRecovering(false);
                setEffectiveSrc(diskFallback);
                return;
            }
        }

        // 5. Try direct Firestore asset recovery (skip if Firestore quota cooldown active)
        if (currAssetId && !triedFirestore && Date.now() >= firestoreQuotaCooldownUntil) {
            setTriedFirestore(true);
            const resolved = await resolveMediaAssetFromFirestore(currAssetId, currPrefW);
            if (resolved) {
                setIsRecovering(false);
                setEffectiveSrc(resolved);
                return;
            }
        }

        // 6. Try explicit fallbackSrc if provided
        if (fallbackSrc && effectiveSrc !== fallbackSrc) {
            setIsRecovering(false);
            setEffectiveSrc(fallbackSrc);
            return;
        }

        // 7. All recovery paths failed: hide broken browser icon cleanly and notify parent
        setIsRecovering(false);
        setLoadFailed(true);
        if (onError) {
            onError(e);
        }
    };

    if (loadFailed || isRecovering) {
        return <>{fallbackElement ?? null}</>;
    }

    if (!effectiveSrc) return <>{fallbackElement ?? null}</>;

    return (
        <img
            src={effectiveSrc}
            loading={loading}
            decoding={decoding}
            referrerPolicy={referrerPolicy}
            onError={handleError}
            style={{ imageRendering: '-webkit-optimize-contrast', ...style }}
            {...rest}
        />
    );
};
