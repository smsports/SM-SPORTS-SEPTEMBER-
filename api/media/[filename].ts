import { handleGetMedia } from '../../lib/mediaService.ts';

export default async function handler(req: any, res: any) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
        return res.status(405).send('Method not allowed');
    }
    req.params = {
        ...(req.params || {}),
        filename: req.query?.filename || req.params?.filename,
    };
    return handleGetMedia(req, res);
}
