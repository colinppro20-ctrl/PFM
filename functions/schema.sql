-- Base Cloudflare D1 des commentaires (liaison « DB » du projet Pages).
-- À exécuter une fois dans chaque base (test et production). Relancer ce fichier n'efface rien.

-- parent_id vide = commentaire ; rempli = réponse à ce commentaire (un seul niveau)
CREATE TABLE IF NOT EXISTS comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product TEXT NOT NULL,
    parent_id INTEGER REFERENCES comments(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    text TEXT NOT NULL,
    likes INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS comments_list ON comments (product, parent_id, id);
CREATE INDEX IF NOT EXISTS comments_parent ON comments (parent_id);

-- Un like par navigateur (visitor = numéro aléatoire créé dans le navigateur)
CREATE TABLE IF NOT EXISTS likes (
    comment_id INTEGER NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
    visitor TEXT NOT NULL,
    PRIMARY KEY (comment_id, visitor)
);

-- Limite d'envois : empreinte chiffrée de l'adresse IP, effacée après environ 1 heure
CREATE TABLE IF NOT EXISTS rate (
    key TEXT NOT NULL,
    at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS rate_key ON rate (key, at);
CREATE INDEX IF NOT EXISTS rate_at ON rate (at);
