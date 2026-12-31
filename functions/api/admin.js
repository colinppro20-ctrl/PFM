// Page admin des commentaires (admin.html).
//   GET  /api/admin[?before=ID]             liste, si connecté
//   POST /api/admin { action: 'login', password } | { action: 'delete', id } | { action: 'logout' }
//
// ADMIN_PASSWORD : secret Cloudflare (12 caractères minimum), jamais dans le code.
// Le changer déconnecte tout le monde.
import { json, readJson, hmac, sameText, rateKey, allowed } from '../_utils.js';

const COOKIE = 'pfmAdmin';
const SESSION = 12 * 3600; // secondes
const PAGE = 50;
const MAX_LOGIN = 10; // essais par heure

function setCookie(value, maxAge) {
    return { 'Set-Cookie': `${COOKIE}=${value}; Path=/api/admin; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Strict` };
}

async function connected(request, env) {
    const match = (request.headers.get('Cookie') || '').match(/(?:^|;\s*)pfmAdmin=(\d+)\.([0-9a-f]{64})/);
    if (!match || Number(match[1]) < Date.now()) return false;
    return sameText(match[2], await hmac(env.ADMIN_PASSWORD, 'session:' + match[1]));
}

function ready(env) {
    return env.DB && env.ADMIN_PASSWORD && env.ADMIN_PASSWORD.length >= 12;
}

export async function onRequestGet({ request, env }) {
    if (!ready(env)) return json({ ok: false, error: 'not_configured' }, 503);
    if (!await connected(request, env)) return json({ ok: false, error: 'login' }, 401);
    const before = Number(new URL(request.url).searchParams.get('before')) || Number.MAX_SAFE_INTEGER;
    try {
        const { results } = await env.DB.prepare(
            `SELECT c.id, c.product, c.name, c.text, c.likes, c.created_at AS date, p.name AS replyTo,
                (SELECT COUNT(*) FROM comments r WHERE r.parent_id = c.id) AS replies
             FROM comments c LEFT JOIN comments p ON p.id = c.parent_id
             WHERE c.id < ? ORDER BY c.id DESC LIMIT ?`
        ).bind(before, PAGE + 1).all();
        return json({ ok: true, comments: results.slice(0, PAGE), more: results.length > PAGE });
    } catch (err) {
        console.error('[admin] lecture', err.message);
        return json({ ok: false }, 500);
    }
}

export async function onRequestPost({ request, env }) {
    if (!ready(env)) return json({ ok: false, error: 'not_configured' }, 503);
    const body = await readJson(request);
    if (!body) return json({ ok: false, error: 'invalid' }, 400);

    try {
        if (body.action === 'login') {
            if (!await allowed(env.DB, await rateKey(request, env.ADMIN_PASSWORD, 'login'), MAX_LOGIN)) {
                return json({ ok: false, error: 'too_many' }, 429);
            }
            if (!await sameText(String(body.password || ''), env.ADMIN_PASSWORD)) {
                return json({ ok: false, error: 'password' }, 401);
            }
            const until = String(Date.now() + SESSION * 1000);
            return json({ ok: true }, 200, setCookie(until + '.' + await hmac(env.ADMIN_PASSWORD, 'session:' + until), SESSION));
        }
        if (body.action === 'logout') return json({ ok: true }, 200, setCookie('', 0));

        if (!await connected(request, env)) return json({ ok: false, error: 'login' }, 401);
        if (body.action === 'delete' && Number.isSafeInteger(body.id)) {
            // Les réponses et les likes partent avec (ON DELETE CASCADE)
            await env.DB.prepare('DELETE FROM comments WHERE id = ?').bind(body.id).run();
            return json({ ok: true });
        }
        return json({ ok: false, error: 'invalid' }, 400);
    } catch (err) {
        console.error('[admin]', err.message);
        return json({ ok: false }, 500);
    }
}

export function onRequest() { return json({ ok: false }, 405); }
