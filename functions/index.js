const functions = require('firebase-functions');
const admin = require('firebase-admin');
const express = require('express');
const cors = require('cors');
const crypto = require('crypto');
const Razorpay = require('razorpay');

if (!admin.apps.length) {
    admin.initializeApp();
}

const db = admin.firestore();
const app = express();

app.use(cors({ origin: true }));

// Capture raw body for signature verification in Cloud Functions
app.use(express.json({
    verify: (req, res, buf) => {
        req.rawBody = buf;
    }
}));

app.use(express.urlencoded({
    extended: true,
    verify: (req, res, buf) => {
        req.rawBody = buf;
    }
}));

async function getAuctionRazorpayConfig(auctionId) {
    let keyId = process.env.RAZORPAY_KEY_ID || '';
    let keySecret = process.env.RAZORPAY_KEY_SECRET || '';
    let webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET || '';

    if (auctionId) {
        try {
            const auctionDoc = await db.collection('auctions').doc(auctionId).get();
            if (auctionDoc.exists) {
                const data = auctionDoc.data() || {};
                const regConfig = data.registrationConfig || {};
                if (regConfig.razorpayKey) keyId = regConfig.razorpayKey;
                if (regConfig.razorpaySecret) keySecret = regConfig.razorpaySecret;
                if (regConfig.razorpayWebhookSecret) webhookSecret = regConfig.razorpayWebhookSecret;
            }
        } catch (err) {
            console.warn(`[Functions Razorpay] Failed to fetch auction ${auctionId} config:`, err);
        }
    }

    return { keyId, keySecret, webhookSecret };
}

async function getRazorpayClient(auctionId) {
    const config = await getAuctionRazorpayConfig(auctionId);
    if (!config.keyId || !config.keySecret) {
        throw new Error('Razorpay Key ID and Secret are not configured.');
    }
    const client = new Razorpay({
        key_id: config.keyId,
        key_secret: config.keySecret
    });
    return { client, config };
}

// 1. Create Razorpay Order
app.post('/create-razorpay-order', async (req, res) => {
    try {
        const { auctionId, registrationData } = req.body;
        if (!auctionId || !registrationData) {
            return res.status(400).json({ error: 'Missing auctionId or registrationData' });
        }

        const auctionDoc = await db.collection('auctions').doc(auctionId).get();
        if (!auctionDoc.exists) return res.status(404).json({ error: 'Auction not found' });

        const auctionData = auctionDoc.data() || {};
        const regConfig = auctionData.registrationConfig || {};
        const finalFee = Number(regConfig.fee) || 0;

        if (finalFee <= 0) {
            return res.status(400).json({ error: 'Free registration, no payment needed' });
        }

        const { client, config } = await getRazorpayClient(auctionId);
        const generatedID = registrationData.playerID || `WAR-${Math.floor(1000 + Math.random() * 9000)}`;

        const regRef = db.collection('auctions').doc(auctionId).collection('registrations').doc();
        const pendingSubmission = {
            ...registrationData,
            id: regRef.id,
            playerID: generatedID,
            paymentStatus: 'PENDING_PAYMENT',
            status: 'PENDING',
            amountExpected: finalFee,
            finalFeePaid: finalFee,
            currency: 'INR',
            paymentMethod: 'RAZORPAY',
            submittedAt: Date.now(),
            createdAt: admin.firestore.FieldValue.serverTimestamp()
        };

        const order = await client.orders.create({
            amount: Math.round(finalFee * 100),
            currency: 'INR',
            receipt: `reg_${regRef.id}`.slice(0, 40),
            notes: {
                auctionId: auctionId,
                registrationId: regRef.id,
                playerName: registrationData.fullName || 'Player',
                playerID: generatedID
            }
        });

        pendingSubmission.razorpayOrderId = order.id;
        await regRef.set(pendingSubmission);

        return res.json({
            success: true,
            orderId: order.id,
            amount: order.amount,
            currency: order.currency,
            keyId: config.keyId,
            registrationId: regRef.id
        });
    } catch (err) {
        console.error('[Functions Order Error]:', err);
        return res.status(500).json({ error: err.message });
    }
});

// 2. Razorpay Webhook
const webhookPaths = [
    '/razorpay-webhook',
    '/web-hook',
    '/webhook',
    '/api/razorpay-webhook',
    '/api/web-hook',
    '/api/webhook'
];

app.post(webhookPaths, async (req, res) => {
    try {
        const signature = req.headers['x-razorpay-signature'];
        const eventId = req.headers['x-razorpay-event-id'] || req.body?.event_id || req.body?.id || `evt_${Date.now()}`;

        if (!signature || !req.rawBody) {
            return res.status(400).json({ error: 'Missing signature or body' });
        }

        const payload = req.body;
        const paymentEntity = payload?.payload?.payment?.entity;
        const orderEntity = payload?.payload?.order?.entity;
        const paymentNotes = paymentEntity?.notes && !Array.isArray(paymentEntity.notes) ? paymentEntity.notes : {};
        const orderNotes = orderEntity?.notes && !Array.isArray(orderEntity.notes) ? orderEntity.notes : {};

        let auctionId = paymentNotes.auctionId || paymentNotes.auction_id || orderNotes.auctionId || orderNotes.auction_id || '';
        let registrationId = paymentNotes.registrationId || paymentNotes.registration_id || orderNotes.registrationId || orderNotes.registration_id || '';
        if (!registrationId && typeof orderEntity?.receipt === 'string' && orderEntity.receipt.startsWith('reg_')) {
            registrationId = orderEntity.receipt.slice(4);
        }

        const orderId = paymentEntity?.order_id || orderEntity?.id || '';
        const paymentId = paymentEntity?.id || '';

        const { webhookSecret } = await getAuctionRazorpayConfig(auctionId);
        if (!webhookSecret || !webhookSecret.trim()) {
            return res.status(500).json({ error: 'Webhook secret is not configured' });
        }

        const expectedSig = crypto.createHmac('sha256', webhookSecret.trim()).update(req.rawBody).digest('hex');
        const sigBuf = Buffer.from(String(signature).trim().toLowerCase(), 'utf8');
        const expBuf = Buffer.from(expectedSig.toLowerCase(), 'utf8');
        if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
            return res.status(400).json({ error: 'Invalid webhook signature' });
        }

        const eventRef = db.collection('webhookEvents').doc(String(eventId).replace(/[^a-zA-Z0-9_\-]/g, '_'));
        const eventDoc = await eventRef.get();
        if (eventDoc.exists && eventDoc.data()?.status === 'PROCESSED') {
            return res.status(200).json({ status: 'already_processed' });
        }

        await eventRef.set({
            eventId,
            event: payload.event,
            auctionId: auctionId || null,
            orderId: orderId || null,
            paymentId: paymentId || null,
            status: 'PROCESSING',
            receivedAt: admin.firestore.FieldValue.serverTimestamp()
        });

        if (payload.event === 'payment.captured' || payload.event === 'order.paid') {
            if (auctionId) {
                let targetRef = null;
                let regData = null;

                if (registrationId) {
                    const docRef = db.collection('auctions').doc(auctionId).collection('registrations').doc(registrationId);
                    const snap = await docRef.get();
                    if (snap.exists) {
                        targetRef = docRef;
                        regData = snap.data();
                    }
                }

                if (!targetRef && orderId) {
                    const snap = await db.collection('auctions').doc(auctionId).collection('registrations')
                        .where('razorpayOrderId', '==', orderId)
                        .limit(1)
                        .get();
                    if (!snap.empty) {
                        targetRef = snap.docs[0].ref;
                        regData = snap.docs[0].data();
                    }
                }

                if (targetRef && regData && regData.paymentStatus !== 'PAID') {
                    const auctionDoc = await db.collection('auctions').doc(auctionId).get();
                    const auctionData = auctionDoc.data() || {};
                    const isAutoApprove = !!auctionData.registrationConfig?.autoApprove;

                    const updatePayload = {
                        paymentStatus: 'PAID',
                        razorpayPaymentId: paymentId,
                        paymentMethod: paymentEntity?.method || 'UPI',
                        amountPaid: Number(paymentEntity?.amount || orderEntity?.amount_paid || orderEntity?.amount || 0) / 100,
                        paymentVerifiedAt: Date.now()
                    };
                    if (orderId && !regData.razorpayOrderId) updatePayload.razorpayOrderId = orderId;
                    if (isAutoApprove && regData.status !== 'APPROVED') updatePayload.status = 'APPROVED';

                    await targetRef.update(updatePayload);

                    if (isAutoApprove && regData.fullName) {
                        const playersCol = db.collection('auctions').doc(auctionId).collection('players');
                        const existing = await playersCol.where('name', '==', regData.fullName).get();
                        if (existing.empty) {
                            await playersCol.add({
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
                                registrationId: targetRef.id,
                                customFields: regData
                            });
                        }
                    }
                }
            }
        } else if (payload.event === 'payment.failed' && auctionId && registrationId) {
            const failRef = db.collection('auctions').doc(auctionId).collection('registrations').doc(registrationId);
            const failSnap = await failRef.get();
            if (failSnap.exists && failSnap.data()?.paymentStatus !== 'PAID') {
                await failRef.update({
                    paymentStatus: 'FAILED',
                    lastPaymentError: paymentEntity?.error_description || 'Payment failed'
                });
            }
        }

        await eventRef.update({
            status: 'PROCESSED',
            processedAt: admin.firestore.FieldValue.serverTimestamp()
        });

        return res.status(200).json({ status: 'ok' });
    } catch (err) {
        console.error('[Functions Webhook Error]:', err);
        return res.status(500).json({ error: err.message });
    }
});

// 3. Reconcile Payment
app.post(['/reconcile-payment', '/api/reconcile-payment'], async (req, res) => {
    try {
        const { auctionId, registrationId, razorpayOrderId, razorpayPaymentId } = req.body;
        if (!auctionId) return res.status(400).json({ error: 'Missing auctionId parameter' });

        const { client } = await getRazorpayClient(auctionId);

        // Case A: Specific registration or order reconciliation
        if (registrationId || razorpayOrderId || razorpayPaymentId) {
            let orderIdToFetch = razorpayOrderId;
            let paymentIdToFetch = razorpayPaymentId;
            let regDoc = null;
            let targetRegId = registrationId;

            if (registrationId) {
                const doc = await db.collection('auctions').doc(auctionId).collection('registrations').doc(registrationId).get();
                if (doc.exists) {
                    regDoc = doc;
                    const d = doc.data() || {};
                    if (!orderIdToFetch && d.razorpayOrderId) orderIdToFetch = d.razorpayOrderId;
                    if (!paymentIdToFetch && d.razorpayPaymentId) paymentIdToFetch = d.razorpayPaymentId;
                }
            }

            if (!targetRegId && orderIdToFetch) {
                const matchSnap = await db.collection('auctions').doc(auctionId).collection('registrations')
                    .where('razorpayOrderId', '==', orderIdToFetch)
                    .limit(1)
                    .get();
                if (!matchSnap.empty) {
                    regDoc = matchSnap.docs[0];
                    targetRegId = regDoc.id;
                }
            }

            let captured = null;
            if (paymentIdToFetch && typeof paymentIdToFetch === 'string' && paymentIdToFetch.trim().startsWith('pay_')) {
                try {
                    const p = await client.payments.fetch(paymentIdToFetch.trim());
                    if (p && p.status === 'captured') captured = p;
                } catch (e) {
                    console.warn('[Reconcile Payment Fetch Error]:', e.error?.description || e.message);
                }
            }

            if (!captured && orderIdToFetch && typeof orderIdToFetch === 'string' && orderIdToFetch.trim().startsWith('order_')) {
                try {
                    const list = await client.orders.fetchPayments(orderIdToFetch.trim());
                    captured = (list?.items || []).find(p => p.status === 'captured') || null;
                } catch (e) {
                    console.warn('[Reconcile Order Payments Error]:', e.error?.description || e.message);
                }
            }

            if (captured && targetRegId) {
                const regRef = db.collection('auctions').doc(auctionId).collection('registrations').doc(targetRegId);
                const regData = (regDoc && regDoc.data()) || {};
                await regRef.update({
                    paymentStatus: 'PAID',
                    status: 'APPROVED',
                    razorpayPaymentId: captured.id,
                    amountPaid: Number(captured.amount) / 100,
                    finalFeePaid: Number(captured.amount) / 100,
                    paymentVerifiedAt: Date.now()
                });

                // Auto-approve player into pool if not already added
                const playersCol = db.collection('auctions').doc(auctionId).collection('players');
                const existing = await playersCol.where('name', '==', regData.fullName).get();
                if (existing.empty && regData.fullName) {
                    await playersCol.add({
                        name: regData.fullName,
                        photoUrl: regData.profilePic || '',
                        category: regData.category || 'Standard',
                        role: regData.playerType || 'All Rounder',
                        basePrice: Number(regData.basePrice) || 0,
                        nationality: 'India',
                        mobile: regData.mobile || '',
                        stats: { matches: 0, runs: 0, wickets: 0 },
                        registrationId: targetRegId
                    });
                }

                return res.json({ reconciled: true, paymentId: captured.id, registrationId: targetRegId });
            }

            return res.json({ reconciled: false, message: 'No captured payment found in Razorpay for this registration/order.' });
        }

        // Case B: Bulk reconcile for all pending registrations in this auction
        const pendingSnap = await db.collection('auctions').doc(auctionId).collection('registrations')
            .where('paymentStatus', '==', 'PENDING_PAYMENT')
            .get();

        let reconciledCount = 0;
        for (const doc of pendingSnap.docs) {
            const data = doc.data();
            if (!data.razorpayOrderId || typeof data.razorpayOrderId !== 'string' || !data.razorpayOrderId.trim().startsWith('order_')) continue;
            try {
                const list = await client.orders.fetchPayments(data.razorpayOrderId.trim());
                const captured = (list?.items || []).find(p => p.status === 'captured');
                if (captured) {
                    await doc.ref.update({
                        paymentStatus: 'PAID',
                        status: 'APPROVED',
                        razorpayPaymentId: captured.id,
                        amountPaid: Number(captured.amount) / 100,
                        finalFeePaid: Number(captured.amount) / 100,
                        paymentVerifiedAt: Date.now()
                    });
                    reconciledCount++;
                }
            } catch (err) {
                console.warn(`[Bulk Reconcile Error for ${doc.id}]:`, err.error?.description || err.message);
            }
        }

        return res.json({ reconciledCount, totalChecked: pendingSnap.size });
    } catch (err) {
        const desc = err.error?.description || err.message || 'Reconciliation failed';
        console.warn('[Reconcile Notice]:', desc);
        return res.status(200).json({ reconciled: false, message: desc });
    }
});

exports.api = functions.https.onRequest(app);
exports.razorpayWebhook = functions.https.onRequest(app);
