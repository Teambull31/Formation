import sqlite3

SCHEMA = """
CREATE TABLE IF NOT EXISTS skills(skill TEXT PRIMARY KEY, xp INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS quest_steps(
    day TEXT, kind TEXT, lesson_id TEXT, done INTEGER,
    PRIMARY KEY(day, kind, lesson_id));
CREATE TABLE IF NOT EXISTS activity_days(day TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS rest_days(day TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS mistakes(question_id TEXT PRIMARY KEY, box INTEGER, due TEXT);
CREATE TABLE IF NOT EXISTS qcm_first(question_id TEXT PRIMARY KEY, correct INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS feynman(lesson_id TEXT PRIMARY KEY, best INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS interview(question_id TEXT PRIMARY KEY, best INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS push_subs(endpoint TEXT PRIMARY KEY, p256dh TEXT NOT NULL, auth TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS tokens(
    id INTEGER PRIMARY KEY CHECK(id=1),
    count INTEGER NOT NULL CHECK(count>=0));
INSERT OR IGNORE INTO tokens(id, count) VALUES (1, 0);
CREATE TABLE IF NOT EXISTS inventory(
    item_id TEXT, name TEXT, type TEXT, rarity TEXT, obtained_at TEXT);
CREATE TABLE IF NOT EXISTS boss_attempts(
    id INTEGER PRIMARY KEY AUTOINCREMENT, boss_id TEXT, phase_reached INTEGER,
    won INTEGER, failed_pattern TEXT, at TEXT);
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS imposed_periods(start TEXT, end TEXT);
CREATE TABLE IF NOT EXISTS cards(card_id TEXT PRIMARY KEY, box INTEGER NOT NULL, due TEXT NOT NULL, intro TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS user_cards(id INTEGER PRIMARY KEY AUTOINCREMENT, front TEXT NOT NULL, back TEXT NOT NULL, created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS articles(module_id TEXT PRIMARY KEY, text TEXT NOT NULL, updated TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS missions_done(mission_id TEXT PRIMARY KEY, proof TEXT NOT NULL, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS review_log(day TEXT NOT NULL, correct INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS exams(module_id TEXT PRIMARY KEY, best INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS unclear(id INTEGER PRIMARY KEY, lesson_id TEXT NOT NULL, excerpt TEXT NOT NULL, at TEXT NOT NULL, UNIQUE(lesson_id, excerpt));
-- tuteur : answer NULL tant que le modèle calcule (en arrière-plan) ; mode ollama, glossaire ou erreur ; card = id de user_cards
-- parking à pensées : une idée qui distrait pendant la lecture, notée pour plus tard
CREATE TABLE IF NOT EXISTS parking(id INTEGER PRIMARY KEY AUTOINCREMENT, text TEXT NOT NULL, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS tutor(id INTEGER PRIMARY KEY AUTOINCREMENT, lesson_id TEXT NOT NULL, question TEXT NOT NULL, answer TEXT, mode TEXT, at TEXT NOT NULL, card INTEGER);
"""


def connect(path: str, schema: bool = True) -> sqlite3.Connection:
    # a per-request connection may be created in another worker thread than the route's
    db = sqlite3.connect(path, check_same_thread=False)
    db.row_factory = sqlite3.Row
    if schema:  # create_app le fait une fois au démarrage ; inutile à chaque requête
        db.executescript(SCHEMA)
        db.commit()
    return db
