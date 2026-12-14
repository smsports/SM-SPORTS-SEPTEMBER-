import { handleRazorpayCallback } from '../lib/razorpayBackend';

export default async function handler(req: any, res: any) {
    return handleRazorpayCallback(req, res);
}
