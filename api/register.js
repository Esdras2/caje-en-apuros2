import { vercel } from './_lib/http.js';
import { register } from './_lib/routes.js';

export const POST = vercel(register);
