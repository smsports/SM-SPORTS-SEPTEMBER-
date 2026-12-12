import { handleVerifyPayment } from '../lib/razorpayBackend';

export default async function handler(req: any, res: any) {
    return handleVerifyPayment(req, res);
}
