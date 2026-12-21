import { vercel } from './_lib/http.js';
import { score } from './_lib/routes.js';

export const POST = vercel(score);
