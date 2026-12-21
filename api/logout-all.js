import { vercel } from './_lib/http.js';
import { logoutAll } from './_lib/routes.js';

export const POST = vercel(logoutAll);
