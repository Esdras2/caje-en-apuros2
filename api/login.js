import { vercel } from './_lib/http.js';
import { login } from './_lib/routes.js';

export const POST = vercel(login);
