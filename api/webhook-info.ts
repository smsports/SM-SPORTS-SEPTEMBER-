import { handleWebhookInfo } from '../lib/razorpayBackend.ts';

export default async function handler(req: any, res: any) {
    return handleWebhookInfo(req, res);
}
