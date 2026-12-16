import { handleYoutubeChannelVideos } from '../lib/razorpayBackend.ts';

export default async function handler(req: any, res: any) {
    return handleYoutubeChannelVideos(req, res);
}
