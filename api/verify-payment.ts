import { handleVerifyPayment } from '../lib/razorpayBackend.ts';

export default async function handler(req: any, res: any) {
    return handleVerifyPayment(req, res);
}
