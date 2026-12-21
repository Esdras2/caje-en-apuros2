import { vercel } from './_lib/http.js';
import { top } from './_lib/routes.js';

export const GET = vercel(top);
