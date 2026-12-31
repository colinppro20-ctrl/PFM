// Pouce sous un commentaire : POST /api/like { id, visitor, liked } → { ok, likes }
// visitor = numéro aléatoire du navigateur : un seul like par navigateur et par commentaire.
import { json, readJson, rateKey, allowed } from '../_utils.js';

const MAX_PER_HOUR = 300;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function onRequestPost({ request, env }) {
    if (!env.DB || !env.TURNSTILE_SECRET_KEY) return json({ ok: false, error: 'not_configured' }, 503);
    const body = await readJson(request);
    if (!body || !Number.isSafeInteger(body.id) || typeof body.visitor !== 'string' || !UUID.test(body.visitor) ||
        typeof body.liked !== 'boolean') return json({ ok: false, error: 'invalid' }, 400);

    try {
        if (!await allowed(env.DB, await rateKey(request, env.TURNSTILE_SECRET_KEY, 'like'), MAX_PER_HOUR)) {
            return json({ ok: false, error: 'too_many' }, 429);
        }
        // Le total est recompté à partir des likes réels : impossible de le fausser en cliquant vite
        const res = await env.DB.batch([
            body.liked
                ? env.DB.prepare('INSERT OR IGNORE INTO likes (comment_id, visitor) SELECT id, ? FROM comments WHERE id = ?').bind(body.visitor, body.id)
                : env.DB.prepare('DELETE FROM likes WHERE visitor = ? AND comment_id = ?').bind(body.visitor, body.id),
            env.DB.prepare('UPDATE comments SET likes = (SELECT COUNT(*) FROM likes WHERE comment_id = ?1) WHERE id = ?1 RETURNING likes').bind(body.id)
        ]);
        const row = res[1].results[0];
        return row ? json({ ok: true, likes: row.likes }) : json({ ok: false, error: 'not_found' }, 404);
    } catch (err) {
        console.error('[like]', err.message);
        return json({ ok: false }, 500);
    }
}

export function onRequest() { return json({ ok: false }, 405); }
