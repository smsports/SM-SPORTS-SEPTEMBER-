import { handleHealth } from '../lib/razorpayBackend';

export default async function handler(req: any, res: any) {
    return handleHealth(req, res);
}
