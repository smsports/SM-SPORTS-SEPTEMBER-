import { handleWebhookGet, handleWebhookPost } from '../lib/razorpayBackend.ts';

export const config = {
    api: {
        bodyParser: false,
    },
};

export default async function handler(req: any, res: any) {
    if (req.method === 'GET') {
        return handleWebhookGet(req, res);
    }
    return handleWebhookPost(req, res);
}
