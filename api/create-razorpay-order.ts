import { handleCreateRazorpayOrder } from '../lib/razorpayBackend';

export default async function handler(req: any, res: any) {
    return handleCreateRazorpayOrder(req, res);
}
