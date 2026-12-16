import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import Razorpay from 'razorpay';
import { initializeApp, getApps, getApp, cert, type App } from 'firebase-admin/app';
import { getFirestore, FieldValue, Firestore } from 'firebase-admin/firestore';

export const CANONICAL_WEBHOOK_URL = 'https://www.smsportslive.in/api/razorpay-webhook';

let cachedFirebaseConfig: { projectId: string; apiKey: string } | null = null;
let cachedAdminDb: Firestore | null = null;
let cachedAdminCredentialMode: 'SERVICE_ACCOUNT' | 'ADC' = 'ADC';

export function getFirebaseConfig(): { projectId: string; apiKey: string } {
    if (!cachedFirebaseConfig) {
        const candidates = [
            path.resolve(process.cwd(), 'firebase-applet-config.json'),
        ];
        try {
            let dir = '';
            if (typeof __dirname !== 'undefined' && __dirname) {
                dir = __dirname;
            } else if (typeof import.meta !== 'undefined' && import.meta?.url) {
                dir = path.dirname(new URL(import.meta.url).pathname);
            }
            if (dir) {
                candidates.push(
                    path.resolve(dir, '..', 'firebase-applet-config.json'),
                    path.resolve(dir, 'firebase-applet-config.json')
                );
            }
        } catch {
            // ignore URL resolution fallback errors in bundled runtimes
        }
        for (const p of candidates) {
            try {
                if (fs.existsSync(p)) {
                    const parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
                    if (parsed?.projectId) {
                        cachedFirebaseConfig = {
                            projectId: parsed.projectId,
                            apiKey: parsed.apiKey || process.env.FIREBASE_API_KEY || 'AIzaSyAHttj5cj_yd4vQMQHy7pH-S8APG2RUhIc',
                        };
                        break;
                    }
                }
            } catch {
                // try next candidate
            }
        }
    }
    return (
        cachedFirebaseConfig || {
            projectId: process.env.FIREBASE_PROJECT_ID || 'sm-sports-1d8ee',
            apiKey: process.env.FIREBASE_API_KEY || 'AIzaSyAHttj5cj_yd4vQMQHy7pH-S8APG2RUhIc',
        }
    );
}

function tryParseServiceAccountJson(text: string): any | null {
    let current = (text || '').trim();
    if (!current) return null;

    // Strip matching outer single quotes if pasted with shell quotes
    if (current.startsWith("'") && current.endsWith("'") && current.length >= 2) {
        current = current.slice(1, -1).trim();
    }

    for (let attempt = 0; attempt < 2; attempt++) {
        if (!current) return null;
        if (current.startsWith('{') || current.startsWith('"')) {
            try {
                const parsed = JSON.parse(current);
                if (typeof parsed === 'string') {
                    current = parsed.trim();
                    continue;
                }
                if (parsed && typeof parsed === 'object') {
                    return parsed;
                }
            } catch {
                // If literal newlines or escaped quotes prevented JSON.parse, try minimal recovery once
                if (attempt === 0 && current.includes('\\"type\\"')) {
                    current = current.replace(/\\"/g, '"').replace(/\\\\n/g, '\\n');
                    continue;
                }
                return null;
            }
        }
        break;
    }
    return null;
}

function parseServiceAccountFromEnv(): any | null {
    const rawJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
    if (rawJson && !['undefined', 'null', 'none', 'false'].includes(rawJson.toLowerCase())) {
        let parsed = tryParseServiceAccountJson(rawJson);

        if (!parsed && /^[A-Za-z0-9+/=_-]+$/.test(rawJson) && rawJson.length >= 16) {
            try {
                const normalizedB64 = rawJson.replace(/-/g, '+').replace(/_/g, '/');
                const decoded = Buffer.from(normalizedB64, 'base64').toString('utf8').trim();
                if (decoded.startsWith('{') || decoded.startsWith('"')) {
                    parsed = tryParseServiceAccountJson(decoded);
                }
            } catch {
                parsed = null;
            }
        }

        if (parsed) {
            if (typeof parsed.private_key === 'string') {
                parsed.private_key = parsed.private_key.replace(/\\n/g, '\n');
            }
            if (parsed.client_email && parsed.private_key) {
                return parsed;
            }
        }
    }

    const clientEmail = process.env.FIREBASE_CLIENT_EMAIL?.trim();
    const privateKey = process.env.FIREBASE_PRIVATE_KEY?.trim();
    if (clientEmail && privateKey) {
        const fbConfig = getFirebaseConfig();
        return {
            project_id: process.env.FIREBASE_PROJECT_ID || fbConfig.projectId,
            client_email: clientEmail,
            private_key: privateKey.replace(/\\n/g, '\n'),
        };
    }

    return null;
}

export function getAdminDb(): Firestore {
    if (cachedAdminDb) return cachedAdminDb;

    const fbConfig = getFirebaseConfig();
    let app: App;
    if (getApps().length > 0) {
        app = getApp();
    } else {
        const serviceAccount = parseServiceAccountFromEnv();
        if (serviceAccount) {
            cachedAdminCredentialMode = 'SERVICE_ACCOUNT';
            app = initializeApp({
                credential: cert(serviceAccount),
                projectId: serviceAccount.project_id || fbConfig.projectId,
            });
        } else {
            cachedAdminCredentialMode = process.env.GOOGLE_APPLICATION_CREDENTIALS ? 'SERVICE_ACCOUNT' : 'ADC';
            app = initializeApp({
                projectId: process.env.FIREBASE_PROJECT_ID || fbConfig.projectId,
            });
        }
    }

    cachedAdminDb = getFirestore(app);
    return cachedAdminDb;
}

export function hasExplicitAdminCredentials(): boolean {
    return Boolean(parseServiceAccountFromEnv() || process.env.GOOGLE_APPLICATION_CREDENTIALS);
}

// =============================================================
// FIRESTORE REST API READ HELPERS (Public read fallback)
// =============================================================
export function parseFirestoreValue(value: any): any {
    if (!value || typeof value !== 'object') return value;
    if ('stringValue' in value) return value.stringValue;
    if ('booleanValue' in value) return value.booleanValue;
    if ('integerValue' in value) return parseInt(value.integerValue, 10);
    if ('doubleValue' in value) return parseFloat(value.doubleValue);
    if ('timestampValue' in value) return value.timestampValue;
    if ('nullValue' in value) return null;
    if ('mapValue' in value) {
        const result: Record<string, any> = {};
        const fields = value.mapValue?.fields || {};
        for (const [k, v] of Object.entries(fields)) {
            result[k] = parseFirestoreValue(v);
        }
        return result;
    }
    if ('arrayValue' in value) {
        const values = value.arrayValue?.values || [];
        return values.map(parseFirestoreValue);
    }
    return value;
}

export function parseFirestoreFields(fields: Record<string, any> = {}): Record<string, any> {
    const result: Record<string, any> = {};
    for (const [k, v] of Object.entries(fields)) {
        result[k] = parseFirestoreValue(v);
    }
    return result;
}

const AUCTION_CACHE_FRESH_TTL_MS = 45_000;
const HEALTH_CACHE_TTL_MS = 5 * 60_000;
const auctionConfigCache = new Map<string, { data: any; fetchedAt: number }>();
const pendingAuctionFetches = new Map<string, Promise<{ data: any | null; quotaExceeded: boolean }>>();
let serverQuotaCooldownUntil = 0;
let cachedHealthStatus: { ready: boolean; checkedAt: number } | null = null;

function isFirestoreQuotaError(err: any): boolean {
    if (!err) return false;
    if (err.code === 8 || err.code === 'resource-exhausted' || err.status === 429) return true;
    const msg = String(err?.message || err || '');
    return msg.includes('RESOURCE_EXHAUSTED') || msg.includes('Quota exceeded') || msg.includes('429');
}

function isQuotaCooldownActive(): boolean {
    return Date.now() < serverQuotaCooldownUntil;
}

function triggerQuotaCooldown(durationMs = 30_000): void {
    serverQuotaCooldownUntil = Math.max(serverQuotaCooldownUntil, Date.now() + durationMs);
}

async function fetchAuctionDocViaRestWithStatus(
    auctionId: string
): Promise<{ status: number; data: any | null }> {
    try {
        const fbConfig = getFirebaseConfig();
        const url = `https://firestore.googleapis.com/v1/projects/${fbConfig.projectId}/databases/(default)/documents/auctions/${encodeURIComponent(auctionId)}?key=${fbConfig.apiKey}`;
        const res = await fetch(url);
        if (res.status === 429) {
            triggerQuotaCooldown();
            return { status: 429, data: null };
        }
        if (!res.ok) return { status: res.status, data: null };
        const json = await res.json();
        if (!json.fields) return { status: 404, data: null };
        return { status: 200, data: parseFirestoreFields(json.fields) };
    } catch {
        return { status: 0, data: null };
    }
}

export async function fetchAuctionDocViaRest(auctionId: string): Promise<any> {
    if (isQuotaCooldownActive()) {
        return auctionConfigCache.get(auctionId)?.data || null;
    }
    const { data } = await fetchAuctionDocViaRestWithStatus(auctionId);
    if (data) {
        auctionConfigCache.set(auctionId, { data, fetchedAt: Date.now() });
    }
    return data;
}

export async function getAuctionDataCached(
    auctionId: string
): Promise<{ data: any | null; quotaExceeded: boolean }> {
    if (!auctionId) return { data: null, quotaExceeded: false };

    const cached = auctionConfigCache.get(auctionId);
    if (cached && Date.now() - cached.fetchedAt < AUCTION_CACHE_FRESH_TTL_MS) {
        return { data: cached.data, quotaExceeded: false };
    }

    if (isQuotaCooldownActive()) {
        return { data: cached?.data ?? null, quotaExceeded: !cached?.data };
    }

    const inflight = pendingAuctionFetches.get(auctionId);
    if (inflight) return inflight;

    const promise = (async (): Promise<{ data: any | null; quotaExceeded: boolean }> => {
        try {
            const restRes = await fetchAuctionDocViaRestWithStatus(auctionId);
            if (restRes.data) {
                auctionConfigCache.set(auctionId, { data: restRes.data, fetchedAt: Date.now() });
                return { data: restRes.data, quotaExceeded: false };
            }
            if (restRes.status === 429) {
                return { data: cached?.data ?? null, quotaExceeded: !cached?.data };
            }
            if (restRes.status === 404) {
                return { data: null, quotaExceeded: false };
            }

            // Only fall back to Admin SDK when REST did not return 404/429 (e.g., restricted rules)
            try {
                const auctionDoc = await getAdminDb().collection('auctions').doc(auctionId).get();
                if (auctionDoc.exists) {
                    const data = auctionDoc.data() || {};
                    auctionConfigCache.set(auctionId, { data, fetchedAt: Date.now() });
                    return { data, quotaExceeded: false };
                }
                return { data: null, quotaExceeded: false };
            } catch (err) {
                if (isFirestoreQuotaError(err)) {
                    triggerQuotaCooldown();
                    return { data: cached?.data ?? null, quotaExceeded: !cached?.data };
                }
                console.warn(`[Razorpay Server] Could not fetch auction ${auctionId} config via Admin SDK:`, err);
            }
            return { data: cached?.data ?? null, quotaExceeded: false };
        } finally {
            pendingAuctionFetches.delete(auctionId);
        }
    })();

    pendingAuctionFetches.set(auctionId, promise);
    return promise;
}

export async function fetchRegistrationDocViaRest(auctionId: string, registrationId: string): Promise<any> {
    if (isQuotaCooldownActive()) return null;
    try {
        const fbConfig = getFirebaseConfig();
        const url = `https://firestore.googleapis.com/v1/projects/${fbConfig.projectId}/databases/(default)/documents/auctions/${encodeURIComponent(auctionId)}/registrations/${encodeURIComponent(registrationId)}?key=${fbConfig.apiKey}`;
        const res = await fetch(url);
        if (res.status === 429) {
            triggerQuotaCooldown();
            return null;
        }
        if (!res.ok) return null;
        const json = await res.json();
        if (!json.fields) return null;
        return { id: registrationId, ...parseFirestoreFields(json.fields) };
    } catch (e) {
        console.warn(`[REST Fallback] Failed to fetch registration ${registrationId}:`, e);
        return null;
    }
}

export async function fetchAllRegistrationsViaRest(auctionId: string): Promise<any[]> {
    if (isQuotaCooldownActive()) return [];
    try {
        const fbConfig = getFirebaseConfig();
        const url = `https://firestore.googleapis.com/v1/projects/${fbConfig.projectId}/databases/(default)/documents/auctions/${encodeURIComponent(auctionId)}/registrations?key=${fbConfig.apiKey}&pageSize=1000`;
        const res = await fetch(url);
        if (res.status === 429) {
            triggerQuotaCooldown();
            return [];
        }
        if (!res.ok) return [];
        const json = await res.json();
        if (!json.documents || !Array.isArray(json.documents)) return [];
        return json.documents.map((doc: any) => {
            const parts = (doc.name || '').split('/');
            const id = parts[parts.length - 1];
            return { id, ...parseFirestoreFields(doc.fields || {}) };
        });
    } catch (e) {
        console.warn(`[REST Fallback] Failed to fetch registrations for ${auctionId}:`, e);
        return [];
    }
}

async function fetchRecentAuctionsViaRest(limitCount = 25): Promise<Array<{ id: string; data: any }>> {
    if (isQuotaCooldownActive()) return [];
    try {
        const fbConfig = getFirebaseConfig();
        const url = `https://firestore.googleapis.com/v1/projects/${fbConfig.projectId}/databases/(default)/documents/auctions?key=${fbConfig.apiKey}&pageSize=${limitCount}`;
        const res = await fetch(url);
        if (res.status === 429) {
            triggerQuotaCooldown();
            return [];
        }
        if (!res.ok) return [];
        const json = await res.json();
        if (!json.documents || !Array.isArray(json.documents)) return [];
        return json.documents.map((doc: any) => {
            const parts = (doc.name || '').split('/');
            const id = parts[parts.length - 1];
            return { id, data: parseFirestoreFields(doc.fields || {}) };
        });
    } catch {
        return [];
    }
}

async function findAuctionAndRegByOrderId(orderId: string): Promise<{ auctionId: string; registrationId: string } | null> {
    if (!orderId || isQuotaCooldownActive()) return null;
    const db = getAdminDb();

    // Try Admin SDK across recent auctions first
    try {
        const auctionsSnap = await db.collection('auctions').orderBy('createdAt', 'desc').limit(25).get();
        for (const aDoc of auctionsSnap.docs) {
            if (isQuotaCooldownActive()) return null;
            const regSnap = await aDoc.ref
                .collection('registrations')
                .where('razorpayOrderId', '==', orderId)
                .limit(1)
                .get();
            if (!regSnap.empty) {
                return { auctionId: aDoc.id, registrationId: regSnap.docs[0].id };
            }
        }
    } catch (err) {
        if (isFirestoreQuotaError(err)) {
            triggerQuotaCooldown();
            return null;
        }
        // Fallback to REST scan if Admin SDK lacks read creds
    }

    const recentAuctions = await fetchRecentAuctionsViaRest(25);
    for (const a of recentAuctions) {
        if (isQuotaCooldownActive()) return null;
        if (!a.data?.registrationConfig?.razorpayKey) continue;
        const regs = await fetchAllRegistrationsViaRest(a.id);
        const match = regs.find((r) => r.razorpayOrderId === orderId);
        if (match) {
            return { auctionId: a.id, registrationId: match.id };
        }
    }
    return null;
}

export async function getAuctionRazorpayConfig(auctionId?: string, prefetchedAuctionData?: any) {
    let keyId = (process.env.RAZORPAY_KEY_ID || '').trim();
    let keySecret = (process.env.RAZORPAY_KEY_SECRET || '').trim();
    let webhookSecret = (process.env.RAZORPAY_WEBHOOK_SECRET || '').trim();
    const envWebhookSecret = webhookSecret;
    let quotaExceeded = false;
    let hasAuctionData = false;

    if (auctionId) {
        let auctionData = prefetchedAuctionData;
        if (!auctionData) {
            const res = await getAuctionDataCached(auctionId);
            auctionData = res.data;
            quotaExceeded = res.quotaExceeded;
        }

        if (auctionData) {
            hasAuctionData = true;
            const regConfig = auctionData.registrationConfig || {};
            if (regConfig.razorpayKey) keyId = String(regConfig.razorpayKey).trim();
            if (regConfig.razorpaySecret) keySecret = String(regConfig.razorpaySecret).trim();
            if (regConfig.razorpayWebhookSecret) webhookSecret = String(regConfig.razorpayWebhookSecret).trim();
        }
    }

    return { keyId, keySecret, webhookSecret, envWebhookSecret, quotaExceeded, hasAuctionData };
}

export async function getRazorpayClient(auctionId: string, prefetchedAuctionData?: any) {
    const config = await getAuctionRazorpayConfig(auctionId, prefetchedAuctionData);
    if (!config.keyId || !config.keySecret) {
        if (config.quotaExceeded && !config.hasAuctionData) {
            const err: any = new Error('Database daily quota temporarily exceeded. Please try again shortly or upgrade Firebase plan.');
            err.statusCode = 503;
            throw err;
        }
        throw new Error('Razorpay Key ID and Key Secret are not configured. Please add them in tournament registration settings or server environment.');
    }
    const client = new Razorpay({
        key_id: config.keyId,
        key_secret: config.keySecret,
    });
    return { client, config };
}

export function getRazorpayErrorMessage(err: any): string {
    if (!err) return 'Unknown error';
    if (err.error && typeof err.error === 'object') {
        return err.error.description || err.error.reason || err.error.code || 'Razorpay validation failed';
    }
    return err.message || String(err);
}

export function setCorsHeaders(res: any) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Razorpay-Signature, X-Razorpay-Event-Id');
}

export async function readRawBody(req: any): Promise<Buffer> {
    if (req.rawBody) {
        return Buffer.isBuffer(req.rawBody) ? req.rawBody : Buffer.from(String(req.rawBody), 'utf8');
    }
    if (Buffer.isBuffer(req.body)) {
        return req.body;
    }
    if (typeof req.body === 'string') {
        return Buffer.from(req.body, 'utf8');
    }
    if (req.readable && typeof req.on === 'function') {
        const chunks: Buffer[] = [];
        for await (const chunk of req) {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        }
        if (chunks.length > 0) {
            return Buffer.concat(chunks);
        }
    }
    return Buffer.from(JSON.stringify(req.body || {}), 'utf8');
}

export function verifyRazorpayHmac(rawBody: Buffer, signature: string, secret: string): boolean {
    if (!rawBody || !signature || !secret) return false;
    const expectedHex = crypto
        .createHmac('sha256', secret.trim())
        .update(rawBody)
        .digest('hex');
    const sigBuf = Buffer.from(signature.trim().toLowerCase(), 'utf8');
    const expBuf = Buffer.from(expectedHex.toLowerCase(), 'utf8');
    if (sigBuf.length !== expBuf.length) return false;
    return crypto.timingSafeEqual(sigBuf, expBuf);
}

export async function syncVerifiedPaymentToFirestore({
    auctionId,
    registrationId,
    orderId,
    paymentId,
    amountInPaise,
    method = 'UPI',
    verifiedVia = 'SERVER_SYNC',
}: {
    auctionId: string;
    registrationId?: string;
    orderId?: string;
    paymentId: string;
    amountInPaise: number;
    method?: string;
    verifiedVia?: string;
}) {
    console.log(`[Syncing Payment] Auction: ${auctionId}, Reg: ${registrationId}, Order: ${orderId}, Payment: ${paymentId}`);
    const db = getAdminDb();

    let targetRegRef: FirebaseFirestore.DocumentReference | null = null;
    let regData: any = null;

    try {
        if (registrationId) {
            try {
                const docRef = db.collection('auctions').doc(auctionId).collection('registrations').doc(registrationId);
                const docSnap = await docRef.get();
                if (docSnap.exists) {
                    targetRegRef = docRef;
                    regData = docSnap.data();
                }
            } catch {
                const restReg = await fetchRegistrationDocViaRest(auctionId, registrationId);
                if (restReg) {
                    targetRegRef = db.collection('auctions').doc(auctionId).collection('registrations').doc(registrationId);
                    regData = restReg;
                }
            }
        }

        if (!targetRegRef && orderId) {
            try {
                const snap = await db
                    .collection('auctions')
                    .doc(auctionId)
                    .collection('registrations')
                    .where('razorpayOrderId', '==', orderId)
                    .limit(1)
                    .get();
                if (!snap.empty) {
                    targetRegRef = snap.docs[0].ref;
                    regData = snap.docs[0].data();
                }
            } catch {
                const allRegs = await fetchAllRegistrationsViaRest(auctionId);
                const match = allRegs.find((r) => r.razorpayOrderId === orderId);
                if (match) {
                    targetRegRef = db.collection('auctions').doc(auctionId).collection('registrations').doc(match.id);
                    regData = match;
                }
            }
        }

        if (!targetRegRef || !regData) {
            console.warn(`[Syncing Payment] Registration doc not found for Auction: ${auctionId}, Order: ${orderId}, Reg: ${registrationId}`);
            return {
                updated: false,
                serverSynced: false,
                notFound: true,
                reason: 'Registration document not found in Firestore',
            };
        }

        if (regData.paymentStatus === 'PAID') {
            if (regData.isDraft) {
                await targetRegRef.update({
                    isDraft: false,
                    paymentVerifiedVia: regData.paymentVerifiedVia || verifiedVia,
                    updatedAt: FieldValue.serverTimestamp(),
                }).catch(() => {});
            }
            console.log(`[Syncing Payment] Registration ${targetRegRef.id} is ALREADY marked as PAID.`);
            return {
                updated: false,
                alreadyPaid: true,
                registrationId: targetRegRef.id,
                serverSynced: true,
            };
        }

        let isAutoApprove = false;
        let auctionData: any = {};
        try {
            const { data } = await getAuctionDataCached(auctionId);
            if (data) {
                auctionData = data;
                isAutoApprove = !!data.registrationConfig?.autoApprove;
            }
        } catch {
            // fallback
        }

        const updatePayload: any = {
            paymentStatus: 'PAID',
            isDraft: false,
            razorpayPaymentId: paymentId,
            paymentMethod: method,
            amountPaid: amountInPaise / 100,
            paymentVerifiedAt: Date.now(),
            paymentVerifiedVia: verifiedVia,
            lastPaymentError: '',
            updatedAt: FieldValue.serverTimestamp(),
        };

        if (orderId && !regData.razorpayOrderId) {
            updatePayload.razorpayOrderId = orderId;
        }

        if (isAutoApprove && regData.status !== 'APPROVED') {
            updatePayload.status = 'APPROVED';
        }

        await targetRegRef.update(updatePayload);
        console.log(`[Syncing Payment] Registration ${targetRegRef.id} status updated to PAID (Draft cleared).`);

        if (isAutoApprove && regData.fullName) {
            try {
                const playersCol = db.collection('auctions').doc(auctionId).collection('players');
                const existingPlayers = await playersCol.where('name', '==', regData.fullName).get();

                if (existingPlayers.empty) {
                    const newPlayer = {
                        name: regData.fullName,
                        photoUrl: regData.profilePic || regData.photoUrl || '',
                        category: regData.category || 'Standard',
                        role: regData.playerType || 'All Rounder',
                        basePrice: Number(regData.basePrice) || auctionData.basePrice || 0,
                        nationality: 'India',
                        mobile: regData.mobile || '',
                        gender: regData.gender || '',
                        dob: regData.dob || '',
                        jerseyName: regData.jerseyName || '',
                        jerseyNumber: regData.jerseyNumber || '',
                        jerseySize: regData.jerseySize || '',
                        speciality: regData.playerType || 'All Rounder',
                        stats: { matches: 0, runs: 0, wickets: 0 },
                        registrationId: targetRegRef.id,
                        customFields: regData,
                    };
                    await playersCol.add(newPlayer);
                    console.log(`[Syncing Payment] Auto-approved player ${regData.fullName} added to player pool.`);
                }
            } catch (poolErr) {
                console.warn('[Syncing Payment] Auto-add player note:', poolErr);
            }
        }

        return {
            updated: true,
            alreadyPaid: false,
            registrationId: targetRegRef.id,
            serverSynced: true,
        };
    } catch (err: any) {
        const msg = err?.message || String(err);
        console.warn('[Syncing Payment] Server write deferred to client/admin sync:', msg);
        return {
            updated: false,
            serverSynced: false,
            registrationId: targetRegRef?.id || registrationId,
            error: msg,
        };
    }
}

async function checkFirebaseAdminConnectivity(): Promise<boolean> {
    if (cachedHealthStatus && Date.now() - cachedHealthStatus.checkedAt < HEALTH_CACHE_TTL_MS) {
        return cachedHealthStatus.ready;
    }
    if (isQuotaCooldownActive()) {
        return cachedHealthStatus?.ready ?? false;
    }
    try {
        await getAdminDb().collection('appConfig').doc('globalSettings').get();
        cachedHealthStatus = { ready: true, checkedAt: Date.now() };
        return true;
    } catch (err) {
        if (isFirestoreQuotaError(err)) {
            triggerQuotaCooldown();
        }
        cachedHealthStatus = { ready: false, checkedAt: Date.now() };
        return false;
    }
}

export async function handleHealth(_req: any, res: any) {
    setCorsHeaders(res);
    const firebaseAdminReady = await checkFirebaseAdminConnectivity();
    return res.status(200).json({
        status: 'ok',
        service: 'SM Sports Razorpay Backend',
        webhookUrl: CANONICAL_WEBHOOK_URL,
        firebaseAdminReady,
        credentialMode: cachedAdminCredentialMode,
        timestamp: Date.now(),
    });
}

export async function handleWebhookInfo(req: any, res: any) {
    setCorsHeaders(res);
    const protocol = req.headers?.['x-forwarded-proto'] || req.protocol || 'https';
    const host = (typeof req.get === 'function' ? req.get('host') : req.headers?.host) || 'www.smsportslive.in';
    const requestWebhookUrl = `${protocol}://${host}/api/razorpay-webhook`;

    return res.status(200).json({
        webhookUrl: CANONICAL_WEBHOOK_URL,
        currentHostWebhookUrl: requestWebhookUrl,
        recommendedEvents: ['payment.captured', 'order.paid', 'payment.failed'],
        status: 'active',
    });
}

export async function handleCreateRazorpayOrder(req: any, res: any) {
    setCorsHeaders(res);
    if (req.method === 'OPTIONS') return res.status(204).end();
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method Not Allowed' });

    try {
        const { auctionId, registrationData, existingRegistrationId } = req.body || {};
        if (!auctionId || !registrationData) {
            return res.status(400).json({ error: 'Missing auctionId or registrationData' });
        }

        const db = getAdminDb();
        const { data: auctionData, quotaExceeded } = await getAuctionDataCached(auctionId);

        if (!auctionData) {
            if (quotaExceeded) {
                return res.status(503).json({
                    error: 'Database daily quota temporarily exceeded. Please try again after reset or upgrade Firebase plan.',
                });
            }
            return res.status(404).json({ error: 'Auction tournament not found' });
        }

        const regConfig = auctionData.registrationConfig || {};
        if (regConfig.registrationStatus === 'CLOSED') {
            return res.status(400).json({ error: 'Registrations are currently closed for this tournament' });
        }

        const baseFee = Number(regConfig.fee) || 0;
        let finalFee = baseFee;

        const promoCode = (registrationData.promoCodeUsed || '').toUpperCase().trim();
        if (promoCode) {
            if (['ADMIN100', 'FREE100', 'ORGANIZER100'].includes(promoCode)) {
                finalFee = 0;
            } else if (promoCode === 'DISCOUNT50') {
                finalFee = Math.max(0, Math.round(baseFee / 2));
            } else {
                try {
                    const codeSnap = await db
                        .collection('auctions')
                        .doc(auctionId)
                        .collection('registrationCodes')
                        .where('code', '==', promoCode)
                        .get();
                    if (!codeSnap.empty) {
                        const codeDoc = codeSnap.docs[0].data();
                        if (codeDoc.isActive && (codeDoc.currentUsage || 0) < (codeDoc.usageLimit || 9999)) {
                            finalFee = 0;
                        }
                    }
                } catch (codeErr) {
                    console.warn('[Create Order] Error checking registration code:', codeErr);
                }
            }
        }

        if (finalFee <= 0) {
            return res.status(400).json({ error: 'This registration has zero fee and does not require Razorpay payment.' });
        }

        const { client, config } = await getRazorpayClient(auctionId, auctionData);

        let regRef = db.collection('auctions').doc(auctionId).collection('registrations').doc();
        let reusedExistingDraft = false;
        let existingPlayerId: string | undefined;

        const safeExistingId =
            typeof existingRegistrationId === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(existingRegistrationId.trim())
                ? existingRegistrationId.trim()
                : '';

        if (safeExistingId) {
            let existingData: any = null;
            try {
                const existingDoc = await db.collection('auctions').doc(auctionId).collection('registrations').doc(safeExistingId).get();
                if (existingDoc.exists) existingData = existingDoc.data();
            } catch {
                existingData = await fetchRegistrationDocViaRest(auctionId, safeExistingId);
            }

            if (existingData && existingData.paymentStatus !== 'PAID' && existingData.status !== 'APPROVED') {
                regRef = db.collection('auctions').doc(auctionId).collection('registrations').doc(safeExistingId);
                reusedExistingDraft = true;
                if (existingData.playerID) existingPlayerId = existingData.playerID;
            }
        }

        const generatedID = existingPlayerId || registrationData.playerID || `WAR-${Math.floor(1000 + Math.random() * 9000)}`;
        const now = Date.now();

        const pendingSubmission: any = {
            ...registrationData,
            id: regRef.id,
            playerID: generatedID,
            isDraft: true,
            draftUpdatedAt: now,
            paymentStatus: 'PENDING_PAYMENT',
            status: 'PENDING',
            amountExpected: finalFee,
            finalFeePaid: finalFee,
            currency: 'INR',
            paymentMethod: 'RAZORPAY',
            lastPaymentError: '',
            submittedAt: registrationData.submittedAt || now,
        };
        if (!reusedExistingDraft) {
            pendingSubmission.createdAt = FieldValue.serverTimestamp();
        } else {
            pendingSubmission.updatedAt = FieldValue.serverTimestamp();
        }

        const amountInPaise = Math.max(100, Math.round(Number(finalFee) * 100));
        const cleanReceipt = `reg_${regRef.id}`.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 40);

        const safeNotes: Record<string, string> = {
            auctionId: String(auctionId).slice(0, 80),
            registrationId: String(regRef.id).slice(0, 80),
            playerName: String(registrationData.fullName || 'Player').slice(0, 80),
            playerMobile: String(registrationData.mobile || '').slice(0, 30),
            playerID: String(generatedID).slice(0, 30),
        };

        const order = await client.orders.create({
            amount: amountInPaise,
            currency: 'INR',
            receipt: cleanReceipt,
            notes: safeNotes,
        });

        pendingSubmission.razorpayOrderId = order.id;
        let persistedToFirestore = false;
        try {
            await regRef.set(pendingSubmission, { merge: reusedExistingDraft });
            persistedToFirestore = true;
        } catch (setErr) {
            console.warn('[Create Order] Admin SDK could not set pending draft reg (client fallback active):', setErr);
        }

        return res.status(200).json({
            success: true,
            orderId: order.id,
            amount: order.amount,
            currency: order.currency,
            keyId: config.keyId,
            registrationId: regRef.id,
            playerID: generatedID,
            reusedDraft: reusedExistingDraft,
            persistedToFirestore,
        });
    } catch (error: any) {
        const errorDesc = getRazorpayErrorMessage(error);
        const status = error?.statusCode === 503 || isFirestoreQuotaError(error) ? 503 : 400;
        console.warn('[Create Razorpay Order Notice]:', errorDesc);
        return res.status(status).json({
            error: errorDesc || 'Failed to create payment order. Please verify Razorpay credentials.',
        });
    }
}

export async function handleWebhookGet(_req: any, res: any) {
    setCorsHeaders(res);
    const firebaseAdminReady = await checkFirebaseAdminConnectivity();
    return res.status(200).json({
        ok: true,
        endpoint: CANONICAL_WEBHOOK_URL,
        expectedMethod: 'POST',
        recommendedEvents: ['payment.captured', 'order.paid', 'payment.failed'],
        firebaseAdminReady,
        hasExplicitServiceAccount: hasExplicitAdminCredentials(),
        timestamp: Date.now(),
    });
}

export async function handleWebhookPost(req: any, res: any) {
    setCorsHeaders(res);
    if (req.method === 'OPTIONS') return res.status(204).end();
    if (req.method === 'GET') return handleWebhookGet(req, res);
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method Not Allowed' });

    try {
        const signatureHeader = req.headers?.['x-razorpay-signature'];
        const signature = Array.isArray(signatureHeader) ? signatureHeader[0] : signatureHeader;

        if (!signature || typeof signature !== 'string') {
            console.warn('[Webhook] Rejected: Missing x-razorpay-signature header');
            return res.status(400).json({ error: 'Missing x-razorpay-signature header' });
        }

        const rawBody = await readRawBody(req);
        if (!rawBody || rawBody.length === 0) {
            console.warn('[Webhook] Rejected: Empty request body');
            return res.status(400).json({ error: 'Empty webhook body' });
        }

        let payload: any;
        try {
            payload = req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)
                ? req.body
                : JSON.parse(rawBody.toString('utf8'));
        } catch {
            return res.status(400).json({ error: 'Invalid JSON webhook payload' });
        }

        const eventHeader = req.headers?.['x-razorpay-event-id'];
        const rawEventId =
            (Array.isArray(eventHeader) ? eventHeader[0] : eventHeader) ||
            payload?.event_id ||
            payload?.id ||
            `evt_${crypto.createHash('sha256').update(rawBody).digest('hex').slice(0, 24)}`;
        const eventId = String(rawEventId).replace(/[^a-zA-Z0-9_\-]/g, '_');

        const eventName = payload?.event;
        const paymentEntity = payload?.payload?.payment?.entity;
        const orderEntity = payload?.payload?.order?.entity;

        const paymentNotes =
            paymentEntity?.notes && !Array.isArray(paymentEntity.notes) ? paymentEntity.notes : {};
        const orderNotes =
            orderEntity?.notes && !Array.isArray(orderEntity.notes) ? orderEntity.notes : {};

        let auctionId: string =
            paymentNotes.auctionId ||
            paymentNotes.auction_id ||
            orderNotes.auctionId ||
            orderNotes.auction_id ||
            '';
        let registrationId: string =
            paymentNotes.registrationId ||
            paymentNotes.registration_id ||
            orderNotes.registrationId ||
            orderNotes.registration_id ||
            '';

        if (!registrationId && typeof orderEntity?.receipt === 'string' && orderEntity.receipt.startsWith('reg_')) {
            registrationId = orderEntity.receipt.slice(4);
        }

        const orderId: string = paymentEntity?.order_id || orderEntity?.id || '';
        const paymentId: string = paymentEntity?.id || '';

        if (!auctionId && orderId) {
            const matched = await findAuctionAndRegByOrderId(orderId);
            if (matched) {
                auctionId = matched.auctionId;
                if (!registrationId) registrationId = matched.registrationId;
            }
        }

        const { webhookSecret, envWebhookSecret } = await getAuctionRazorpayConfig(auctionId || undefined);

        const candidateSecrets = Array.from(
            new Set([webhookSecret, envWebhookSecret].map((s) => (s || '').trim()).filter(Boolean))
        );

        if (candidateSecrets.length === 0) {
            console.error('[Webhook] Webhook secret not configured in auction settings or server env.');
            return res.status(500).json({
                error: 'Webhook secret is not configured. Save your Razorpay Webhook Secret in Tournament Registration Settings or set RAZORPAY_WEBHOOK_SECRET in server environment variables.',
            });
        }

        const signatureValid = candidateSecrets.some((sec) =>
            verifyRazorpayHmac(rawBody, signature, sec)
        );

        if (!signatureValid) {
            console.error('[Webhook] Signature verification failed for event:', eventName, 'auctionId:', auctionId || 'none');
            return res.status(400).json({ error: 'Invalid webhook signature' });
        }

        console.log(`[Webhook Verified] Event: ${eventName}, EventId: ${eventId}, Auction: ${auctionId}, Reg: ${registrationId}, Order: ${orderId}, Payment: ${paymentId}`);

        const db = getAdminDb();
        const eventRef = db.collection('webhookEvents').doc(eventId);
        let canTrackEvents = true;

        try {
            const eventDoc = await eventRef.get();
            if (eventDoc.exists && eventDoc.data()?.status === 'PROCESSED') {
                console.log(`[Webhook Idempotency] Event ${eventId} was already processed.`);
                return res.status(200).json({ status: 'already_processed', eventId });
            }

            await eventRef.set({
                eventId,
                event: eventName || 'unknown',
                auctionId: auctionId || null,
                registrationId: registrationId || null,
                orderId: orderId || null,
                paymentId: paymentId || null,
                receivedAt: FieldValue.serverTimestamp(),
                status: 'PROCESSING',
            });
        } catch (idempErr: any) {
            canTrackEvents = false;
            console.warn('[Webhook Event Log Notice]:', idempErr?.message);
        }

        if (eventName === 'payment.captured' || eventName === 'order.paid') {
            if (!auctionId) {
                return res.status(200).json({
                    status: 'ignored_missing_auction',
                    eventId,
                    message: 'Signature verified, but event payload does not reference an auction registration.',
                });
            }

            const syncResult = await syncVerifiedPaymentToFirestore({
                auctionId,
                registrationId: registrationId || undefined,
                orderId: orderId || undefined,
                paymentId: paymentId || '',
                amountInPaise: Number(paymentEntity?.amount || orderEntity?.amount_paid || orderEntity?.amount || 0),
                method: paymentEntity?.method || 'UPI',
            });

            if (!syncResult.serverSynced) {
                if (syncResult.notFound) {
                    if (canTrackEvents) {
                        await eventRef.set(
                            { status: 'REG_NOT_FOUND', error: syncResult.reason, updatedAt: FieldValue.serverTimestamp() },
                            { merge: true }
                        ).catch(() => {});
                    }
                    return res.status(200).json({
                        status: 'registration_not_found',
                        eventId,
                        auctionId,
                        registrationId,
                        orderId,
                    });
                }

                // Firestore write failed (for example, missing FIREBASE_SERVICE_ACCOUNT_JSON on Vercel)
                // Return 500 so Razorpay logs the real error and retries once fixed!
                return res.status(500).json({
                    error: 'Webhook verified, but Firestore update failed. Ensure FIREBASE_SERVICE_ACCOUNT_JSON is configured on the server.',
                    details: syncResult.error || syncResult.reason || 'Firestore write failed',
                });
            }

            if (canTrackEvents) {
                await eventRef.set(
                    {
                        status: 'PROCESSED',
                        registrationId: syncResult.registrationId || registrationId || null,
                        processedAt: FieldValue.serverTimestamp(),
                    },
                    { merge: true }
                ).catch(() => {});
            }

            return res.status(200).json({
                status: 'ok',
                eventId,
                registrationId: syncResult.registrationId,
                updated: syncResult.updated,
                alreadyPaid: !!syncResult.alreadyPaid,
            });
        }

        if (eventName === 'payment.failed') {
            if (auctionId && registrationId) {
                try {
                    const regRef = db.collection('auctions').doc(auctionId).collection('registrations').doc(registrationId);
                    const regSnap = await regRef.get();
                    if (regSnap.exists && regSnap.data()?.paymentStatus !== 'PAID') {
                        await regRef.update({
                            paymentStatus: 'FAILED',
                            lastPaymentError: paymentEntity?.error_description || 'Payment failed',
                            updatedAt: FieldValue.serverTimestamp(),
                        });
                    }
                } catch (failErr: any) {
                    console.warn('[Webhook] Could not mark registration as FAILED:', failErr?.message);
                }
            }
        }

        if (canTrackEvents) {
            await eventRef.set(
                { status: 'PROCESSED', processedAt: FieldValue.serverTimestamp() },
                { merge: true }
            ).catch(() => {});
        }

        return res.status(200).json({ status: 'ok', eventId, event: eventName });
    } catch (error: any) {
        console.error('[Webhook Processing Error]:', error);
        return res.status(500).json({ error: error?.message || 'Internal webhook error' });
    }
}

async function ensurePaymentCaptured(client: Razorpay, payment: any): Promise<any | null> {
    if (!payment) return null;
    if (payment.status === 'captured') return payment;
    if (payment.status === 'authorized') {
        try {
            const captured = await client.payments.capture(
                payment.id,
                payment.amount,
                payment.currency || 'INR'
            );
            if (captured && (captured.status === 'captured' || captured.captured)) {
                return captured;
            }
        } catch (capErr: any) {
            const msg = getRazorpayErrorMessage(capErr).toLowerCase();
            if (msg.includes('already been captured') || msg.includes('already captured')) {
                const refreshed = await client.payments.fetch(payment.id).catch(() => null);
                if (refreshed?.status === 'captured') return refreshed;
            } else {
                console.warn(`[Capture Payment Note] ${payment.id}:`, getRazorpayErrorMessage(capErr));
            }
        }
        const reFetched = await client.payments.fetch(payment.id).catch(() => null);
        if (reFetched?.status === 'captured') return reFetched;
    }
    return null;
}

export async function handleVerifyPayment(req: any, res: any) {
    setCorsHeaders(res);
    if (req.method === 'OPTIONS') return res.status(204).end();
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method Not Allowed' });

    try {
        const { auctionId, registrationId, razorpayOrderId, razorpayPaymentId, razorpaySignature, verifiedVia } = req.body || {};

        if (!auctionId || !razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
            return res.status(400).json({ error: 'Missing payment verification details' });
        }

        const { config, client } = await getRazorpayClient(auctionId);

        const expectedSign = crypto
            .createHmac('sha256', config.keySecret)
            .update(`${razorpayOrderId}|${razorpayPaymentId}`)
            .digest('hex');

        const sigBuf = Buffer.from(String(razorpaySignature).trim().toLowerCase(), 'utf8');
        const expBuf = Buffer.from(expectedSign.toLowerCase(), 'utf8');
        if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
            return res.status(400).json({ error: 'Invalid payment signature. Verification failed.' });
        }

        const fetchedPayment = await client.payments.fetch(razorpayPaymentId);
        const payment = await ensurePaymentCaptured(client, fetchedPayment);
        if (!payment || payment.status !== 'captured') {
            return res.status(400).json({ error: `Payment is not in captured state. Current state: ${fetchedPayment?.status || 'unknown'}` });
        }

        const allowedSources = ['CHECKOUT_CALLBACK', 'REDIRECT_CALLBACK', 'RETURN_RECONCILE'];
        const safeVerifiedVia = allowedSources.includes(verifiedVia) ? verifiedVia : 'CHECKOUT_CALLBACK';

        const syncResult = await syncVerifiedPaymentToFirestore({
            auctionId,
            registrationId,
            orderId: razorpayOrderId,
            paymentId: razorpayPaymentId,
            amountInPaise: Number(payment.amount),
            method: payment.method || 'UPI',
            verifiedVia: safeVerifiedVia,
        });

        return res.status(200).json({
            success: true,
            paymentId: razorpayPaymentId,
            orderId: razorpayOrderId,
            amount: Number(payment.amount) / 100,
            status: payment.status,
            method: payment.method || 'UPI',
            verifiedVia: safeVerifiedVia,
            ...syncResult,
        });
    } catch (error: any) {
        const errorDesc = getRazorpayErrorMessage(error);
        console.warn('[Verify Payment Warning]:', errorDesc);
        return res.status(400).json({ error: errorDesc || 'Payment verification failed' });
    }
}

export async function handleRazorpayCallback(req: any, res: any) {
    setCorsHeaders(res);
    if (req.method === 'OPTIONS') return res.status(204).end();

    const redirectTo = (location: string) => {
        try {
            res.statusCode = 303;
            res.setHeader('Location', location);
            return res.end();
        } catch {
            return res.end();
        }
    };

    const pickScalar = (val: any): string => {
        if (Array.isArray(val)) return String(val[0] ?? '');
        if (val === undefined || val === null) return '';
        return String(val);
    };

    const sanitizeId = (val: any) => {
        const str = pickScalar(val).trim();
        return /^[a-zA-Z0-9_-]{1,80}$/.test(str) ? str : '';
    };

    let safeAuctionId = sanitizeId(req.query?.auctionId);
    let safeRegId = sanitizeId(req.query?.regId ?? req.query?.registrationId);

    try {
        let parsedBody: Record<string, any> =
            req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body) ? { ...req.body } : {};

        if (!parsedBody.razorpay_payment_id && !parsedBody.error) {
            try {
                const raw = await readRawBody(req);
                const rawText = raw.toString('utf8').trim();
                if (rawText) {
                    if (rawText.startsWith('{')) {
                        parsedBody = { ...parsedBody, ...JSON.parse(rawText) };
                    } else {
                        const params = new URLSearchParams(rawText);
                        params.forEach((v, k) => {
                            if (!(k in parsedBody)) parsedBody[k] = v;
                        });
                    }
                }
            } catch {
                // ignore raw body fallback errors
            }
        }

        if (!safeAuctionId) safeAuctionId = sanitizeId(parsedBody.auctionId);
        if (!safeRegId) safeRegId = sanitizeId(parsedBody.regId ?? parsedBody.registrationId);

        const paymentId = pickScalar(parsedBody.razorpay_payment_id ?? req.query?.razorpay_payment_id).trim();
        const orderId = pickScalar(parsedBody.razorpay_order_id ?? req.query?.razorpay_order_id).trim();
        const signature = pickScalar(parsedBody.razorpay_signature ?? req.query?.razorpay_signature).trim();

        const errDesc = pickScalar(
            parsedBody.error?.description ??
            parsedBody['error[description]'] ??
            req.query?.['error[description]'] ??
            parsedBody.error?.reason ??
            parsedBody['error[reason]'] ??
            ''
        ).trim();

        if (!safeAuctionId && orderId) {
            try {
                const matched = await findAuctionAndRegByOrderId(orderId);
                if (matched) {
                    safeAuctionId = sanitizeId(matched.auctionId);
                    if (!safeRegId) safeRegId = sanitizeId(matched.registrationId);
                }
            } catch {
                // ignore lookup error
            }
        }

        if (!safeAuctionId) {
            return redirectTo('/#/');
        }

        const baseRegPath = `/#/auction/${encodeURIComponent(safeAuctionId)}/register`;

        if (paymentId && orderId && signature) {
            try {
                const { config, client } = await getRazorpayClient(safeAuctionId);
                const expectedSign = crypto
                    .createHmac('sha256', config.keySecret)
                    .update(`${orderId}|${paymentId}`)
                    .digest('hex');

                const sigBuf = Buffer.from(signature.toLowerCase(), 'utf8');
                const expBuf = Buffer.from(expectedSign.toLowerCase(), 'utf8');
                const isValidSig = sigBuf.length === expBuf.length && crypto.timingSafeEqual(sigBuf, expBuf);

                if (isValidSig) {
                    const fetched = await client.payments.fetch(paymentId);
                    const payment = await ensurePaymentCaptured(client, fetched);
                    if (payment && payment.status === 'captured') {
                        const syncResult = await syncVerifiedPaymentToFirestore({
                            auctionId: safeAuctionId,
                            registrationId: safeRegId || undefined,
                            orderId,
                            paymentId,
                            amountInPaise: Number(payment.amount),
                            method: payment.method || 'UPI',
                            verifiedVia: 'REDIRECT_CALLBACK',
                        });

                        const finalRegId = sanitizeId(syncResult.registrationId) || safeRegId;
                        const qs = new URLSearchParams({
                            ...(finalRegId ? { regId: finalRegId } : {}),
                            payment: 'received',
                            paymentId,
                            orderId,
                        });
                        return redirectTo(`${baseRegPath}?${qs.toString()}`);
                    }
                }
            } catch (cbErr: any) {
                console.warn('[Razorpay Callback] Verification fallback:', getRazorpayErrorMessage(cbErr));
            }
        } else if (paymentId) {
            // Handle callback redirect when Razorpay passes paymentId without orderId/signature
            try {
                const { client } = await getRazorpayClient(safeAuctionId);
                const fetched = await client.payments.fetch(paymentId);
                const payment = await ensurePaymentCaptured(client, fetched);
                if (payment && payment.status === 'captured') {
                    const syncResult = await syncVerifiedPaymentToFirestore({
                        auctionId: safeAuctionId,
                        registrationId: safeRegId || payment.notes?.registrationId || undefined,
                        orderId: orderId || payment.order_id || undefined,
                        paymentId: payment.id,
                        amountInPaise: Number(payment.amount),
                        method: payment.method || 'UPI',
                        verifiedVia: 'REDIRECT_CALLBACK',
                    });

                    const finalRegId = sanitizeId(syncResult.registrationId) || safeRegId;
                    const qs = new URLSearchParams({
                        ...(finalRegId ? { regId: finalRegId } : {}),
                        payment: 'received',
                        paymentId: payment.id,
                        ...(orderId || payment.order_id ? { orderId: orderId || payment.order_id } : {}),
                    });
                    return redirectTo(`${baseRegPath}?${qs.toString()}`);
                }
            } catch (cbErr: any) {
                console.warn('[Razorpay Callback] Payment fetch fallback:', getRazorpayErrorMessage(cbErr));
            }
        }

        // Payment was cancelled, failed, or not yet captured — keep as Draft and return user cleanly
        if (safeRegId) {
            try {
                const db = getAdminDb();
                const regRef = db.collection('auctions').doc(safeAuctionId).collection('registrations').doc(safeRegId);
                const snap = await regRef.get();
                if (snap.exists && snap.data()?.paymentStatus !== 'PAID') {
                    await regRef.update({
                        isDraft: true,
                        draftUpdatedAt: Date.now(),
                        paymentStatus: errDesc ? 'FAILED' : 'PENDING_PAYMENT',
                        ...(errDesc ? { lastPaymentError: errDesc.slice(0, 200) } : {}),
                        updatedAt: FieldValue.serverTimestamp(),
                    });
                }
            } catch {
                // Non-blocking if Admin SDK credentials are unavailable
            }
        }

        const draftQs = new URLSearchParams({
            ...(safeRegId ? { regId: safeRegId } : {}),
            payment: 'draft',
            ...(errDesc ? { reason: errDesc.slice(0, 120) } : {}),
        });
        return redirectTo(`${baseRegPath}?${draftQs.toString()}`);
    } catch (outerErr: any) {
        console.warn('[Razorpay Callback] Unexpected error fallback:', getRazorpayErrorMessage(outerErr));
        if (safeAuctionId) {
            const fallbackQs = new URLSearchParams({
                ...(safeRegId ? { regId: safeRegId } : {}),
                payment: 'draft',
            });
            return redirectTo(`/#/auction/${encodeURIComponent(safeAuctionId)}/register?${fallbackQs.toString()}`);
        }
        return redirectTo('/#/');
    }
}

export async function handleReconcilePayment(req: any, res: any) {
    setCorsHeaders(res);
    if (req.method === 'OPTIONS') return res.status(204).end();
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method Not Allowed' });

    const normMobile10 = (v: any) => {
        const d = String(v || '').replace(/\D/g, '');
        return d.length >= 10 ? d.slice(-10) : d;
    };

    try {
        const { auctionId, registrationId, razorpayOrderId, razorpayPaymentId } = req.body || {};
        if (!auctionId) {
            return res.status(400).json({ error: 'auctionId is required' });
        }

        const db = getAdminDb();
        const { client } = await getRazorpayClient(auctionId);

        if (registrationId || razorpayOrderId || razorpayPaymentId) {
            let orderIdToFetch = razorpayOrderId;
            let paymentIdToFetch = razorpayPaymentId;
            let regDocMobile = '';

            if (registrationId && (!orderIdToFetch || !paymentIdToFetch)) {
                const restReg = await fetchRegistrationDocViaRest(auctionId, registrationId);
                if (restReg) {
                    if (!orderIdToFetch) orderIdToFetch = restReg.razorpayOrderId;
                    if (!paymentIdToFetch) paymentIdToFetch = restReg.razorpayPaymentId;
                    regDocMobile = normMobile10(restReg.mobile);
                } else {
                    try {
                        const regDoc = await db
                            .collection('auctions')
                            .doc(auctionId)
                            .collection('registrations')
                            .doc(registrationId)
                            .get();
                        if (regDoc.exists) {
                            const data = regDoc.data();
                            if (!orderIdToFetch) orderIdToFetch = data?.razorpayOrderId;
                            if (!paymentIdToFetch) paymentIdToFetch = data?.razorpayPaymentId;
                            regDocMobile = normMobile10(data?.mobile);
                        }
                    } catch {
                        // ignore
                    }
                }
            }

            let capturedPayment: any = null;

            if (paymentIdToFetch && typeof paymentIdToFetch === 'string' && paymentIdToFetch.trim().startsWith('pay_')) {
                try {
                    const p = await client.payments.fetch(paymentIdToFetch.trim());
                    capturedPayment = await ensurePaymentCaptured(client, p);
                } catch (e: any) {
                    console.warn(`[Reconcile] Payment ID ${paymentIdToFetch} fetch note:`, getRazorpayErrorMessage(e));
                }
            }

            if (!capturedPayment && orderIdToFetch && typeof orderIdToFetch === 'string' && orderIdToFetch.trim().startsWith('order_')) {
                try {
                    const paymentsList = await client.orders.fetchPayments(orderIdToFetch.trim());
                    const items = paymentsList?.items || [];
                    const candidate =
                        items.find((p: any) => p.status === 'captured') ||
                        items.find((p: any) => p.status === 'authorized');
                    if (candidate) {
                        capturedPayment = await ensurePaymentCaptured(client, candidate);
                    }
                } catch (e: any) {
                    console.warn(`[Reconcile] Order ID ${orderIdToFetch} fetch note:`, getRazorpayErrorMessage(e));
                }
            }

            if (!capturedPayment && registrationId) {
                try {
                    const recentList = await client.payments.all({ count: 50 });
                    const items = (recentList?.items || []).filter(
                        (p: any) => p.status === 'captured' || p.status === 'authorized'
                    );
                    const match =
                        items.find((p: any) => p.notes?.registrationId === registrationId) ||
                        (regDocMobile.length >= 10
                            ? items.find(
                                  (p: any) =>
                                      p.notes?.auctionId === auctionId &&
                                      normMobile10(p.notes?.playerMobile || p.contact) === regDocMobile
                              )
                            : undefined);
                    if (match) {
                        capturedPayment = await ensurePaymentCaptured(client, match);
                    }
                } catch {
                    // ignore recent payments fallback error
                }
            }

            if (!capturedPayment) {
                return res.status(200).json({
                    reconciled: false,
                    message: 'No captured payment found in Razorpay for the given details. You can use "Mark Paid" to approve manually.',
                });
            }

            const syncResult = await syncVerifiedPaymentToFirestore({
                auctionId,
                registrationId,
                orderId: orderIdToFetch || capturedPayment.order_id,
                paymentId: capturedPayment.id,
                amountInPaise: Number(capturedPayment.amount),
                method: capturedPayment.method || 'UPI',
                verifiedVia: 'RETURN_RECONCILE',
            });

            return res.status(200).json({
                reconciled: true,
                paymentId: capturedPayment.id,
                orderId: orderIdToFetch || capturedPayment.order_id,
                amount: Number(capturedPayment.amount) / 100,
                status: capturedPayment.status,
                method: capturedPayment.method || 'UPI',
                registrationId: registrationId || syncResult.registrationId,
                syncResult,
            });
        }

        let allRegistrations = await fetchAllRegistrationsViaRest(auctionId);
        if (allRegistrations.length === 0) {
            try {
                const snap = await db.collection('auctions').doc(auctionId).collection('registrations').get();
                allRegistrations = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
            } catch (err: any) {
                console.warn('[Reconcile Bulk] Admin SDK query warning:', err.message);
            }
        }

        const pendingList = allRegistrations.filter(
            (r) =>
                r.paymentStatus !== 'PAID' &&
                r.paymentStatus !== 'COMPLETED' &&
                r.paymentStatus !== 'FREE' &&
                r.paymentStatus !== 'ADMIN_EXEMPT' &&
                (r.paymentStatus === 'PENDING_PAYMENT' || r.paymentStatus === 'FAILED' || r.isDraft)
        );

        const usedPaymentIds = new Set(
            allRegistrations.map((r) => r.razorpayPaymentId).filter((pid) => typeof pid === 'string' && pid.trim())
        );

        let recentPayments: any[] = [];
        if (pendingList.length > 0) {
            try {
                const recentResp = await client.payments.all({ count: 100 });
                recentPayments = (recentResp?.items || []).filter(
                    (p: any) => (p.status === 'captured' || p.status === 'authorized') && !usedPaymentIds.has(p.id)
                );
            } catch (err: any) {
                console.warn('[Reconcile Bulk] Recent payments fetch note:', getRazorpayErrorMessage(err));
            }
        }

        const results: any[] = [];
        const reconciledItems: any[] = [];

        for (const reg of pendingList) {
            const orderId = reg.razorpayOrderId;
            let captured: any = null;

            if (orderId && typeof orderId === 'string' && orderId.trim().startsWith('order_')) {
                try {
                    const paymentsList = await client.orders.fetchPayments(orderId.trim());
                    const items = paymentsList?.items || [];
                    const candidate =
                        items.find((p: any) => p.status === 'captured') ||
                        items.find((p: any) => p.status === 'authorized');
                    if (candidate) {
                        captured = await ensurePaymentCaptured(client, candidate);
                    }
                } catch (err: any) {
                    console.warn(`[Reconcile Bulk] Order ${orderId} check note:`, getRazorpayErrorMessage(err));
                }
            }

            if (!captured && recentPayments.length > 0) {
                const regMob = normMobile10(reg.mobile);
                const candidate =
                    recentPayments.find(
                        (p) => !usedPaymentIds.has(p.id) && p.notes?.registrationId === reg.id
                    ) ||
                    (orderId
                        ? recentPayments.find((p) => !usedPaymentIds.has(p.id) && p.order_id === orderId)
                        : undefined) ||
                    (regMob.length >= 10
                        ? recentPayments.find(
                              (p) =>
                                  !usedPaymentIds.has(p.id) &&
                                  p.notes?.auctionId === auctionId &&
                                  normMobile10(p.notes?.playerMobile || p.contact) === regMob
                          )
                        : undefined);
                if (candidate) {
                    captured = await ensurePaymentCaptured(client, candidate);
                }
            }

            if (captured) {
                usedPaymentIds.add(captured.id);
                await syncVerifiedPaymentToFirestore({
                    auctionId,
                    registrationId: reg.id,
                    orderId: orderId || captured.order_id,
                    paymentId: captured.id,
                    amountInPaise: Number(captured.amount),
                    method: captured.method || 'UPI',
                    verifiedVia: 'ADMIN_RECONCILE',
                });
                const item = {
                    registrationId: reg.id,
                    playerName: reg.fullName,
                    orderId: orderId || captured.order_id || '',
                    paymentId: captured.id,
                    amount: Number(captured.amount) / 100,
                    method: captured.method || 'UPI',
                    status: 'RECONCILED_TO_PAID',
                };
                results.push(item);
                reconciledItems.push(item);
            } else {
                results.push({ registrationId: reg.id, playerName: reg.fullName, status: 'NO_PAYMENT_FOUND' });
            }
        }

        return res.status(200).json({
            reconciledCount: reconciledItems.length,
            totalChecked: pendingList.length,
            reconciledItems,
            details: results,
        });
    } catch (error: any) {
        const desc = getRazorpayErrorMessage(error);
        console.warn('[Reconcile Notice]:', desc);
        return res.status(200).json({
            reconciled: false,
            message: desc || 'Reconciliation check completed without matches.',
            error: desc,
        });
    }
}

export async function handleYoutubeChannelVideos(req: any, res: any) {
    setCorsHeaders(res);
    try {
        const rawChannel = String(req.query?.channelUrl || '').trim();
        if (!rawChannel) {
            return res.status(400).json({ ok: false, error: 'Missing channelUrl query parameter' });
        }

        let normalized = rawChannel;
        if (!/^https?:\/\//i.test(normalized)) {
            if (normalized.startsWith('@')) {
                normalized = `https://www.youtube.com/${normalized}`;
            } else if (/^UC[a-zA-Z0-9_-]{20,}$/.test(normalized)) {
                normalized = `https://www.youtube.com/channel/${normalized}`;
            } else {
                normalized = `https://${normalized}`;
            }
        }

        let parsedUrl: URL;
        try {
            parsedUrl = new URL(normalized);
        } catch {
            return res.status(400).json({ ok: false, error: 'Invalid YouTube channel URL' });
        }

        const host = parsedUrl.hostname.replace(/^www\./i, '').replace(/^m\./i, '').toLowerCase();
        if (host !== 'youtube.com') {
            return res.status(400).json({ ok: false, error: 'URL must be an official youtube.com channel link' });
        }

        const cleanPath = parsedUrl.pathname
            .replace(/\/(videos|streams|live|featured|playlists|shorts|about)\/?$/i, '')
            .replace(/\/+$/, '');
        const baseChannelUrl = `https://www.youtube.com${cleanPath}`;

        const ytHeaders: Record<string, string> = {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'en-US,en;q=0.9',
        };

        const fetchTab = async (tabUrl: string) => {
            const ac = new AbortController();
            const tid = setTimeout(() => ac.abort(), 9000);
            try {
                const r = await fetch(tabUrl, { headers: ytHeaders, signal: ac.signal });
                clearTimeout(tid);
                if (!r.ok) return '';
                return await r.text();
            } catch {
                clearTimeout(tid);
                return '';
            }
        };

        const [streamsHtml, videosHtml] = await Promise.all([
            fetchTab(`${baseChannelUrl}/streams`),
            fetchTab(`${baseChannelUrl}/videos`),
        ]);

        const primaryHtml = streamsHtml || videosHtml;
        if (!primaryHtml) {
            return res.status(200).json({ ok: false, error: 'Could not reach YouTube channel page.' });
        }

        const channelId =
            primaryHtml.match(/"externalId":"(UC[a-zA-Z0-9_-]+)"/)?.[1] ||
            primaryHtml.match(/"browseId":"(UC[a-zA-Z0-9_-]+)"/)?.[1] ||
            '';

        const channelTitle =
            primaryHtml.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
            primaryHtml.match(/<meta[^>]+name=["']title["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
            cleanPath.replace(/^\//, '');

        interface ExtractedVideo {
            videoId: string;
            title: string;
            status: 'LIVE' | 'UPCOMING' | 'ENDED';
            metaText: string;
            durationText: string;
            scheduledAt: string;
            thumbnailUrl: string;
            youtubeUrl: string;
            isStream: boolean;
        }

        const parseYtTabHtml = (html: string, isStreamTab: boolean): ExtractedVideo[] => {
            if (!html) return [];
            const match = html.match(/var ytInitialData = (\{[\s\S]*?\});<\/script>/);
            if (!match?.[1]) return [];

            let data: any;
            try {
                data = JSON.parse(match[1]);
            } catch {
                return [];
            }

            const items: ExtractedVideo[] = [];
            const walk = (node: any) => {
                if (!node || typeof node !== 'object') return;

                if (node.lockupViewModel && node.lockupViewModel.contentId) {
                    const lm = node.lockupViewModel;
                    const vid = String(lm.contentId || '').trim();
                    if (/^[a-zA-Z0-9_-]{11}$/.test(vid)) {
                        const meta = lm.metadata?.lockupMetadataViewModel;
                        const title = meta?.title?.content || '';
                        const rows: string[] = (meta?.metadata?.contentMetadataViewModel?.metadataRows || [])
                            .flatMap((r: any) => (r.metadataParts || []).map((p: any) => p.text?.content || ''))
                            .filter(Boolean);
                        const badges: any[] = [];
                        for (const ov of lm.contentImage?.thumbnailViewModel?.overlays || []) {
                            for (const b of ov.thumbnailBottomOverlayViewModel?.badges || []) {
                                if (b.thumbnailBadgeViewModel) badges.push(b.thumbnailBadgeViewModel);
                            }
                        }

                        const isLive =
                            badges.some((b) => String(b.badgeStyle || '').includes('LIVE') || /^live$/i.test(b.text || '')) ||
                            rows.some((r) => /watching/i.test(r));
                        const isUpcoming =
                            !isLive &&
                            (badges.some((b) => String(b.badgeStyle || '').includes('UPCOMING') || /upcoming|premiere|scheduled/i.test(b.text || '')) ||
                                rows.some((r) => /scheduled|premieres|waiting/i.test(r)));

                        const thumbs = lm.contentImage?.thumbnailViewModel?.image?.sources || [];
                        const thumbUrl = thumbs[thumbs.length - 1]?.url || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;
                        const metaJoined = rows.join(' • ');
                        const schedulePart = rows.find((r) => /scheduled|premieres/i.test(r)) || '';

                        items.push({
                            videoId: vid,
                            title: title || `Stream ${vid}`,
                            status: isLive ? 'LIVE' : isUpcoming ? 'UPCOMING' : 'ENDED',
                            metaText: metaJoined,
                            durationText: !isLive && !isUpcoming ? (badges[0]?.text || '') : '',
                            scheduledAt: schedulePart,
                            thumbnailUrl: thumbUrl,
                            youtubeUrl: `https://www.youtube.com/watch?v=${vid}`,
                            isStream: isStreamTab,
                        });
                    }
                    return;
                }

                const vr = node.videoRenderer || node.gridVideoRenderer;
                if (vr && vr.videoId) {
                    const vid = String(vr.videoId).trim();
                    if (/^[a-zA-Z0-9_-]{11}$/.test(vid)) {
                        const title =
                            vr.title?.runs?.map((r: any) => r.text).join('') ||
                            vr.title?.simpleText ||
                            `Video ${vid}`;
                        const badgeText = (vr.badges || [])
                            .map((b: any) => b.metadataBadgeRenderer?.label || b.metadataBadgeRenderer?.style || '')
                            .join(' ');
                        const overlayStyles = (vr.thumbnailOverlays || [])
                            .map((o: any) => o.thumbnailOverlayTimeStatusRenderer?.style || o.thumbnailOverlayTimeStatusRenderer?.text?.simpleText || '')
                            .join(' ');
                        const isLive = /LIVE/i.test(badgeText) || /LIVE/i.test(overlayStyles);
                        const isUpcoming = !isLive && (Boolean(vr.upcomingEventData) || /UPCOMING/i.test(overlayStyles));

                        let scheduledAt = '';
                        if (vr.upcomingEventData?.startTime) {
                            const ts = Number(vr.upcomingEventData.startTime) * 1000;
                            if (Number.isFinite(ts) && ts > 0) {
                                scheduledAt = new Date(ts).toLocaleString([], {
                                    month: 'short',
                                    day: 'numeric',
                                    hour: '2-digit',
                                    minute: '2-digit',
                                });
                            }
                        }

                        const publishedText = vr.publishedTimeText?.simpleText || '';
                        const viewText = vr.shortViewCountText?.simpleText || '';
                        const thumbs = vr.thumbnail?.thumbnails || [];
                        const thumbUrl = thumbs[thumbs.length - 1]?.url || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;

                        items.push({
                            videoId: vid,
                            title,
                            status: isLive ? 'LIVE' : isUpcoming ? 'UPCOMING' : 'ENDED',
                            metaText: [viewText, publishedText].filter(Boolean).join(' • '),
                            durationText: vr.lengthText?.simpleText || '',
                            scheduledAt: scheduledAt || (isUpcoming ? publishedText : ''),
                            thumbnailUrl: thumbUrl,
                            youtubeUrl: `https://www.youtube.com/watch?v=${vid}`,
                            isStream: isStreamTab,
                        });
                    }
                    return;
                }

                if (Array.isArray(node)) {
                    for (const child of node) walk(child);
                } else {
                    for (const val of Object.values(node)) walk(val);
                }
            };

            walk(data);
            return items;
        };

        const streamItems = parseYtTabHtml(streamsHtml, true);
        const videoItems = parseYtTabHtml(videosHtml, false);

        const byId = new Map<string, ExtractedVideo>();
        const priority = { LIVE: 3, UPCOMING: 2, ENDED: 1 };
        for (const item of [...streamItems, ...videoItems]) {
            const prev = byId.get(item.videoId);
            if (!prev || priority[item.status] > priority[prev.status]) {
                byId.set(item.videoId, item);
            }
        }

        const all = Array.from(byId.values());
        return res.status(200).json({
            ok: true,
            fetchedAt: Date.now(),
            channelId,
            channelTitle,
            channelUrl: baseChannelUrl,
            live: all.filter((v) => v.status === 'LIVE'),
            upcoming: all.filter((v) => v.status === 'UPCOMING'),
            past: all.filter((v) => v.status === 'ENDED'),
            all,
        });
    } catch (err: any) {
        return res.status(200).json({
            ok: false,
            error: err?.message || 'Failed to read YouTube channel videos',
        });
    }
}
