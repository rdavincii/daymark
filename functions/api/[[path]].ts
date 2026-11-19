/** Cloudflare Pages Function: every /api/* request is handled by the Daymark API. */
import { handleApi, type Env } from '../../server/app';

export const onRequest = (ctx: { request: Request; env: Env }) => handleApi(ctx.request, ctx.env);
