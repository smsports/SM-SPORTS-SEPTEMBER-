import { handleReconcilePayment } from '../lib/razorpayBackend';

export default async function handler(req: any, res: any) {
    return handleReconcilePayment(req, res);
}
