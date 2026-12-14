import React, { useState, useEffect } from 'react';
import { db } from '../firebase';

// Global in-memory cache for resolved /api/media/<assetId> Blob ObjectURLs
// so switching tabs or steps renders immediately with zero flicker or re-fetching.
const resolvedMediaCache = new Map<string, string>();
const pendingResolutions = new Map<string, Promise<string | null>>();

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
    // Strip query params and file extension
    clean = clean.split('?')[0].split('#')[0];
    const lastDot = clean.lastIndexOf('.');
    return lastDot > 0 ? clean.slice(0, lastDot) : clean;
}

export async function resolveMediaAssetFromFirestore(assetId: string): Promise<string | null> {
    if (!assetId) return null;

    const cached = resolvedMediaCache.get(assetId);
    if (cached) return cached;

    const existingPromise = pendingResolutions.get(assetId);
    if (existingPromise) return existingPromise;

    const task = (async (): Promise<string | null> => {
        try {
            const docSnap = await db.collection('mediaAssets').doc(assetId).get();
            if (!docSnap.exists) return null;

            const data = docSnap.data() || {};
            const mimeType: string = data.mimeType || 'image/jpeg';

            let b64 = '';
            if (typeof data.dataUrl === 'string' && data.dataUrl.length > 0) {
                const commaIdx = data.dataUrl.indexOf(',');
                b64 = commaIdx >= 0 ? data.dataUrl.slice(commaIdx + 1) : data.dataUrl;
            } else {
                const totalChunks = Number(data.totalChunks) || 1;
                const chunksSnap = await db
                    .collection('mediaAssets')
                    .doc(assetId)
                    .collection('chunks')
                    .get();

                if (!chunksSnap.empty) {
                    const chunkItems: Array<{ index: number; data: string }> = [];
                    chunksSnap.forEach((cDoc) => {
                        const cData = cDoc.data() || {};
                        chunkItems.push({
                            index: Number(cData.index) || 0,
                            data: String(cData.data || ''),
                        });
                    });
                    chunkItems.sort((a, b) => a.index - b.index);
                    b64 = chunkItems.map((c) => c.data).join('');
                } else if (totalChunks > 1) {
                    const parts: string[] = [];
                    for (let i = 0; i < totalChunks; i++) {
                        const cDoc = await db
                            .collection('mediaAssets')
                            .doc(assetId)
                            .collection('chunks')
                            .doc(`chunk_${i}`)
                            .get();
                        if (cDoc.exists) {
                            parts.push(String(cDoc.data()?.data || ''));
                        }
                    }
                    b64 = parts.join('');
                }
            }

            if (!b64) return null;

            // Decode base64 into binary Uint8Array -> Blob -> ObjectURL (preserves 100% original bytes)
            const cleanB64 = b64.replace(/\s+/g, '');
            const binaryString = atob(cleanB64);
            const len = binaryString.length;
            const bytes = new Uint8Array(len);
            for (let i = 0; i < len; i++) {
                bytes[i] = binaryString.charCodeAt(i);
            }
            const blob = new Blob([bytes], { type: mimeType });
            const objectUrl = URL.createObjectURL(blob);
            resolvedMediaCache.set(assetId, objectUrl);
            return objectUrl;
        } catch (err) {
            console.warn('[MediaImage] Firestore resolution notice for', assetId, err);
            return null;
        } finally {
            pendingResolutions.delete(assetId);
        }
    })();

    pendingResolutions.set(assetId, task);
    return task;
}

/**
 * Resolves a media URL (/api/media/*, /uploads/*, media-asset://*) to a browser-usable
 * URL (checks HTTP endpoint first for relative /api/media paths, then falls back to Firestore).
 */
export async function resolveMediaSrc(src?: string | null): Promise<string> {
    if (!src || typeof src !== 'string') return '';
    const assetId = extractMediaAssetId(src);
    if (!assetId) return src;

    const cached = resolvedMediaCache.get(assetId);
    if (cached) return cached;

    if (!src.startsWith('media-asset://')) {
        try {
            const resp = await fetch(src, { method: 'HEAD' });
            if (resp.ok) {
                const ct = resp.headers.get('content-type') || '';
                if (!ct.includes('text/html')) {
                    return src;
                }
            }
        } catch (_) {}
    }

    const fromFirestore = await resolveMediaAssetFromFirestore(assetId);
    return fromFirestore || src;
}

interface MediaImageProps extends React.ImgHTMLAttributes<HTMLImageElement> {
    src?: string | null;
    fallbackSrc?: string | null;
}

/**
 * Renders images seamlessly across Vercel, Express dev/prod servers, and Firestore-backed mediaAssets.
 * Guarantees 100% original uploaded resolution and automatically falls back to direct Firestore
 * reconstruction if /api/media/* returns 404 or is unavailable.
 */
export const MediaImage: React.FC<MediaImageProps> = ({
    src,
    fallbackSrc,
    onError,
    style,
    loading = 'eager',
    decoding = 'async',
    referrerPolicy = 'no-referrer',
    ...rest
}) => {
    const initialAssetId = extractMediaAssetId(src);
    const cachedInit = initialAssetId ? resolvedMediaCache.get(initialAssetId) : null;

    const [effectiveSrc, setEffectiveSrc] = useState<string | undefined>(() => {
        if (!src) return fallbackSrc || undefined;
        if (src.startsWith('media-asset://')) return cachedInit || undefined;
        return cachedInit || src;
    });
    const [triedFirestore, setTriedFirestore] = useState<boolean>(Boolean(cachedInit));

    useEffect(() => {
        let cancelled = false;
        const assetId = extractMediaAssetId(src);

        if (!src) {
            setEffectiveSrc(fallbackSrc || undefined);
            setTriedFirestore(false);
            return;
        }

        if (assetId) {
            const cached = resolvedMediaCache.get(assetId);
            if (cached) {
                setEffectiveSrc(cached);
                setTriedFirestore(true);
                return;
            }
            if (src.startsWith('media-asset://')) {
                setTriedFirestore(true);
                resolveMediaAssetFromFirestore(assetId).then((resolved) => {
                    if (!cancelled) {
                        setEffectiveSrc(resolved || fallbackSrc || undefined);
                    }
                });
                return () => {
                    cancelled = true;
                };
            }
        }

        setEffectiveSrc(src);
        setTriedFirestore(false);
        return () => {
            cancelled = true;
        };
    }, [src, fallbackSrc]);

    const handleError = (e: React.SyntheticEvent<HTMLImageElement, Event>) => {
        const assetId = extractMediaAssetId(src);
        if (assetId && !triedFirestore) {
            setTriedFirestore(true);
            resolveMediaAssetFromFirestore(assetId).then((resolved) => {
                if (resolved) {
                    setEffectiveSrc(resolved);
                } else if (fallbackSrc && effectiveSrc !== fallbackSrc) {
                    setEffectiveSrc(fallbackSrc);
                }
            });
            return;
        }
        if (fallbackSrc && effectiveSrc !== fallbackSrc) {
            setEffectiveSrc(fallbackSrc);
            return;
        }
        if (onError) {
            onError(e);
        }
    };

    if (!effectiveSrc) return null;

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
