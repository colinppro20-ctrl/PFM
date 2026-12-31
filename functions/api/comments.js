// Commentaires des fiches produits (sans compte, publication directe).
//   GET  /api/comments?product=tote[&before=ID]                    liste (les plus récents d'abord)
//   POST /api/comments { product, parentId?, name, text, token }   publier un commentaire ou une réponse
//
// Réglages dans Cloudflare > pfm > Settings (séparés pour Production et Preview) :
//   DB                     base D1 (tables : functions/schema.sql)
//   TURNSTILE_SITE_KEY     clé publique de l'anti-spam, transmise à la page
//   TURNSTILE_SECRET_KEY   clé secrète de l'anti-spam
import { json, readJson, rateKey, allowed, cleanRate } from '../_utils.js';

const PRODUCTS = ['beanie', 'tote'];
const PAGE = 20;
const MAX_PER_HOUR = 20; // large : en 4G/5G, plusieurs personnes partagent la même adresse IP

const view = (r) => ({ id: r.id, name: r.name, text: r.text, likes: r.likes, date: r.created_at });

function clean(value, max) {
    // Retire les caractères invisibles (sauf retour à la ligne) et ceux qui inversent le sens du texte
    return String(value == null ? '' : value)
        .replace(/\r\n?/g, '\n')
        .replace(/[\u0000-\u0009\u000B-\u001F\u007F\u200B\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, '')
        .trim().slice(0, max).trim();
}

function ready(env) {
    return env.DB && env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET_KEY;
}

async function human(env, request, token) {
    if (typeof token !== 'string' || !token || token.length > 2048) return false;
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST',
        body: new URLSearchParams({
            secret: env.TURNSTILE_SECRET_KEY,
            response: token,
            remoteip: request.headers.get('CF-Connecting-IP') || ''
        }),
        signal: AbortSignal.timeout(10_000)
    });
    return (await res.json()).success === true;
}

export async function onRequestGet({ request, env, waitUntil }) {
    if (!ready(env)) return json({ ok: false, error: 'not_configured' }, 503);
    const params = new URL(request.url).searchParams;
    const product = params.get('product');
    if (!PRODUCTS.includes(product)) return json({ ok: false, error: 'invalid' }, 400);
    const before = Number(params.get('before')) || Number.MAX_SAFE_INTEGER;

    try {
        const [list, count] = await env.DB.batch([
            env.DB.prepare('SELECT * FROM comments WHERE product = ? AND parent_id IS NULL AND id < ? ORDER BY id DESC LIMIT ?')
                .bind(product, before, PAGE + 1),
            env.DB.prepare('SELECT COUNT(*) AS n FROM comments WHERE product = ?').bind(product)
        ]);
        const rows = list.results.slice(0, PAGE);
        const comments = rows.map((r) => ({ ...view(r), replies: [] }));
        if (rows.length) {
            const byId = new Map(comments.map((c) => [c.id, c]));
            const replies = await env.DB.prepare(
                `SELECT * FROM comments WHERE parent_id IN (${rows.map(() => '?').join(',')}) ORDER BY id`
            ).bind(...rows.map((r) => r.id)).all();
            replies.results.forEach((r) => byId.get(r.parent_id).replies.push(view(r)));
        }
        waitUntil(cleanRate(env.DB).catch(() => {}));
        return json({
            ok: true, siteKey: env.TURNSTILE_SITE_KEY, total: count.results[0].n, comments,
            more: list.results.length > PAGE
        });
    } catch (err) {
        console.error('[comments] lecture', err.message);
        return json({ ok: false }, 500);
    }
}

export async function onRequestPost({ request, env }) {
    if (!ready(env)) return json({ ok: false, error: 'not_configured' }, 503);
    const body = await readJson(request);
    if (!body) return json({ ok: false, error: 'invalid' }, 400);

    const text = clean(body.text, 500);
    const name = clean(body.name, 30).replace(/\s+/g, ' ') || 'Anonymous';
    const parentId = body.parentId == null ? null : Number(body.parentId);
    if (!PRODUCTS.includes(body.product) || !text || (parentId !== null && !Number.isSafeInteger(parentId))) {
        return json({ ok: false, error: 'invalid' }, 400);
    }

    try {
        if (!await allowed(env.DB, await rateKey(request, env.TURNSTILE_SECRET_KEY, 'comment'), MAX_PER_HOUR)) {
            return json({ ok: false, error: 'too_many' }, 429);
        }
        if (!await human(env, request, body.token)) return json({ ok: false, error: 'not_verified' }, 403);

        if (parentId !== null) {
            const parent = await env.DB.prepare('SELECT id FROM comments WHERE id = ? AND product = ? AND parent_id IS NULL')
                .bind(parentId, body.product).first();
            if (!parent) return json({ ok: false, error: 'not_found' }, 404);
        }
        const row = await env.DB.prepare(
            'INSERT INTO comments (product, parent_id, name, text, created_at) VALUES (?, ?, ?, ?, ?) RETURNING *'
        ).bind(body.product, parentId, name, text, Date.now()).first();
        return json({ ok: true, comment: { ...view(row), replies: [] } }, 201);
    } catch (err) {
        console.error('[comments] envoi', err.message);
        return json({ ok: false }, 500);
    }
}

// Toute autre méthode → 405
export function onRequest() { return json({ ok: false }, 405); }
