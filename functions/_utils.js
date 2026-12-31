// Outils communs aux fonctions des commentaires (ce fichier n'est pas une adresse du site).
const HOUR = 3600_000;
const encoder = new TextEncoder();

export function json(data, status = 200, headers = {}) {
    return Response.json(data, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
}

// Lit un petit JSON ; null si illisible ou trop gros
export async function readJson(request, max = 10_000) {
    if (!(request.headers.get('Content-Type') || '').includes('application/json')) return null;
    const raw = await request.text();
    if (raw.length > max) return null;
    try {
        const body = JSON.parse(raw);
        return body && typeof body === 'object' ? body : null;
    } catch (e) { return null; }
}

export async function hmac(secret, message) {
    const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(message));
    return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Compare sans s'arrêter à la première différence : le temps de réponse ne donne pas d'indice
export async function sameText(a, b) {
    const salt = crypto.randomUUID();
    const [x, y] = await Promise.all([hmac(salt, a), hmac(salt, b)]);
    let diff = 0;
    for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
    return diff === 0;
}

// L'adresse IP n'est jamais enregistrée telle quelle, seulement son empreinte chiffrée
export async function rateKey(request, secret, kind) {
    const ip = request.headers.get('CF-Connecting-IP') || 'local';
    return kind + ':' + await hmac(secret, 'rate:' + ip);
}

// true si l'envoi est autorisé (max par heure)
export async function allowed(db, key, max) {
    const now = Date.now();
    const res = await db.batch([
        db.prepare('DELETE FROM rate WHERE at < ?').bind(now - HOUR),
        db.prepare('INSERT INTO rate (key, at) VALUES (?, ?)').bind(key, now),
        db.prepare('SELECT COUNT(*) AS n FROM rate WHERE key = ?').bind(key)
    ]);
    return res[2].results[0].n <= max;
}

export function cleanRate(db) {
    return db.prepare('DELETE FROM rate WHERE at < ?').bind(Date.now() - HOUR).run();
}
