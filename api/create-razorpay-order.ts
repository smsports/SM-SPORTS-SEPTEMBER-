import { handleCreateRazorpayOrder } from '../lib/razorpayBackend.ts';

export default async function handler(req: any, res: any) {
    return handleCreateRazorpayOrder(req, res);
}
