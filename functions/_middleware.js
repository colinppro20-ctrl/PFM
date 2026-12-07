// Fichiers internes du repo : jamais servis publiquement (équivalent des règles 404 de _redirects sur Netlify).
// Ne s'exécute que sur les chemins listés dans _routes.json (pas sur chaque page/image → quota gratuit préservé).
const BLOCKED = [/^\/claude\.md$/i, /^\/\.gitignore$/i, /^\/_redirects$/i, /^\/_routes\.json$/i,
    /^\/netlify(\/|$)/i, /^\/functions(\/|$)/i];

export async function onRequest({ request, next }) {
    const path = new URL(request.url).pathname;
    if (BLOCKED.some((re) => re.test(path))) {
        return new Response('Not found', { status: 404, headers: { 'Content-Type': 'text/plain' } });
    }
    return next();
}
