"""Rappel quotidien par notification Web Push (PWA)."""
import base64
import json
import os
import sqlite3
from datetime import date, timedelta
from urllib.parse import urlsplit

from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
from py_vapid import Vapid
from pywebpush import WebPushException, webpush

# Le serveur POSTe vers l'endpoint fourni par le navigateur : seuls les services push connus sont acceptés.
PUSH_HOSTS = ("fcm.googleapis.com", "updates.push.services.mozilla.com", "push.apple.com",
              "notify.windows.com", "push.services.mozilla.com")
CONTACT = os.environ.get("FORMATION_PUSH_CONTACT", "mailto:formation@example.test")  # exigé par VAPID


def endpoint_ok(url: str) -> bool:
    parts = urlsplit(url)
    host = (parts.hostname or "").lower()
    return parts.scheme == "https" and parts.port in (None, 443) and not parts.username and \
        any(host == h or host.endswith("." + h) for h in PUSH_HOSTS)


def _setting(db: sqlite3.Connection, key: str) -> str | None:
    row = db.execute("SELECT value FROM settings WHERE key = ?", (key,)).fetchone()
    return row[0] if row else None


def _put(db: sqlite3.Connection, key: str, value: str) -> None:
    db.execute("INSERT OR REPLACE INTO settings(key, value) VALUES (?, ?)", (key, value))


def vapid(db: sqlite3.Connection) -> tuple[Vapid, str]:
    """Clés VAPID du serveur (créées au premier usage) et clé publique pour PushManager.subscribe."""
    pem = _setting(db, "vapid_private")
    if pem is None:
        v = Vapid()
        v.generate_keys()
        _put(db, "vapid_private", v.private_pem().decode())
        db.commit()
    else:
        v = Vapid.from_pem(pem.encode())
    raw = v.public_key.public_bytes(Encoding.X962, PublicFormat.UncompressedPoint)
    return v, base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def subscribe(db: sqlite3.Connection, sub: dict) -> None:
    db.execute("INSERT OR REPLACE INTO push_subs(endpoint, p256dh, auth) VALUES (?, ?, ?)",
               (sub["endpoint"], sub["keys"]["p256dh"], sub["keys"]["auth"]))
    db.commit()


def unsubscribe(db: sqlite3.Connection, endpoint: str) -> None:
    db.execute("DELETE FROM push_subs WHERE endpoint = ?", (endpoint,))
    db.commit()


def count_subs(db: sqlite3.Connection) -> int:
    return db.execute("SELECT COUNT(*) FROM push_subs").fetchone()[0]


def send_all(db: sqlite3.Connection, title: str, body: str, *, sender=webpush, extra: dict | None = None) -> int:
    """Envoie à tous les abonnements ; supprime ceux que le service push déclare disparus (404/410). Retourne les envois réussis."""
    v, _ = vapid(db)
    sent = 0
    for endpoint, p256dh, auth in db.execute("SELECT endpoint, p256dh, auth FROM push_subs").fetchall():
        if not endpoint_ok(endpoint):  # base modifiée à la main ? on n'appelle pas
            continue
        try:
            sender({"endpoint": endpoint, "keys": {"p256dh": p256dh, "auth": auth}},
                   data=json.dumps({"title": title, "body": body, **(extra or {})}), vapid_private_key=v,
                   vapid_claims={"sub": CONTACT}, timeout=10)
            sent += 1
        except WebPushException as e:
            if e.response is not None and e.response.status_code in (404, 410):
                unsubscribe(db, endpoint)
        except Exception:  # réseau coupé : on réessaiera au prochain passage
            continue
    return sent


DEFAULT_HOUR = 19  # heure locale (FORMATION_TZ) du rappel ; réglable dans l'appli


def remind_hour(db: sqlite3.Connection) -> int:
    v = _setting(db, "remind_hour")
    return int(v) if v is not None and v.isdigit() else DEFAULT_HOUR


def reminder_due(db: sqlite3.Connection, today: date) -> bool:
    """Rappel seulement s'il y a des abonnés, aucune activité ni repos aujourd'hui, et pas déjà rappelé aujourd'hui."""
    day = today.isoformat()
    if count_subs(db) == 0 or _setting(db, "last_reminder") == day:
        return False
    return not db.execute("SELECT 1 FROM activity_days WHERE day = ? UNION SELECT 1 FROM rest_days WHERE day = ?",
                          (day, day)).fetchone()


SESSION_REVIEWS = 15  # = SESSION côté appli (10 questions + 5 cartes)
SESSION_FAST = 8  # = SESSION_FAST côté appli : révisions acquises, on arrive plus vite à la leçon


def pace(db: sqlite3.Connection, today: date) -> str:
    """Rythme du jour, d'après les 7 jours d'avant : fast au-dessus de 85 %, consolidate sous 60 %, normal sinon
    (ou moins de 10 réponses). Pas les réponses du jour : une séance ratée changeait l'objectif en route (8 puis 15),
    et la séance faite n'était jamais cochée."""
    n, ok = db.execute("SELECT COUNT(*), COALESCE(SUM(correct), 0) FROM review_log WHERE day >= ? AND day < ?",
                       ((today - timedelta(days=7)).isoformat(), today.isoformat())).fetchone()
    if n < 10:
        return "normal"
    rate = round(100 * ok / n)
    return "fast" if rate > 85 else "consolidate" if rate < 60 else "normal"


def session_reviews(db: sqlite3.Connection, today: date) -> int:
    """Révisions avant la leçon, comme le bouton de séance : 8 au rythme rapide, 15 sinon."""
    return SESSION_FAST if pace(db, today) == "fast" else SESSION_REVIEWS

# deux boutons au plus sur Android : l'audio, ou le minimum qui fait compter la journée
ACTIONS = [{"action": "ecoute", "title": "🎧 Écoute"}, {"action": "mini", "title": "⏱ J'ai 2 min"}]


def remind(db: sqlite3.Connection, today: date, streak: int, *, sender=webpush, plan_line: str | None = None,
           hour: int | None = None, question: str | None = None, next_lesson: str | None = None,
           panne: str | None = None) -> int:
    """`hour` : heure locale courante ; le timer tourne chaque heure et seul le créneau choisi envoie (None : pas de filtre)."""
    if hour is not None and hour != remind_hour(db):
        return 0
    if not reminder_due(db, today):
        return 0
    day = today.isoformat()
    due = db.execute("SELECT (SELECT COUNT(*) FROM mistakes WHERE due <= ?) + (SELECT COUNT(*) FROM cards WHERE due <= ?)",
                     (day, day)).fetchone()[0]
    if due and next_lesson:  # comme le bouton de séance : 15 révisions au plus, puis la leçon (pas un tas de 40)
        n = min(due, session_reviews(db, today))
        effort = f"{n} révision(s) (≈ {max(1, -(-n // 2))} min) puis la leçon « {next_lesson} »"
    elif due:  # un effort chiffré et petit se lance plus facilement qu'un vague « 15 minutes »
        effort = f"{due} révision(s) en attente, ≈ {max(1, -(-due // 2))} min"  # ≈ 30 s par révision
    if due:
        body = f"Ta série de {streak} jours t'attend : {effort}." if streak else f"{effort} : la série démarre."
    else:
        body = f"Ta série de {streak} jours t'attend : 15 minutes suffisent." if streak else "15 minutes aujourd'hui, et la série démarre."
    if cue := _setting(db, "habit_cue"):  # déclencheur choisi : l'habitude s'accroche à un geste quotidien
        body = f"{cue} → lance l'épisode du jour ou la révision express. {body}"
    if plan_line:
        body = f"{plan_line}. {body}"
    title, url = "Formation : quête du jour", "/?tab=quete"
    # le lien tient la promesse du texte (« N révision(s) puis la leçon ») : la séance plafonnée du bouton de séance ;
    # sans « seance », l'appli servait toutes les révisions dues (40 si 40 sont dues), et la panne finissait en impasse
    seance = f"&seance={pace(db, today)}" if due and next_lesson else ""
    if panne and (not question or today.toordinal() % 2):  # un jour sur deux avec la question : la nouveauté accroche
        title, body = "Formation · panne du jour", f"« {panne} » : un fichier cassé à réparer, 2 min.\n{body}"
        url = f"/?tab=revisions&sub=debug{seance}"  # après la panne : « Continuer la séance » (révisions, puis la leçon)
    elif question:  # une vraie question dans la notification : on révise déjà en la lisant
        title, body, url = "Formation · question du jour", f"{question[:160]}\n{body}", f"/?tab=revisions{seance}"
    n = send_all(db, title, body, sender=sender, extra={"url": url, "actions": ACTIONS})
    if n:
        _put(db, "last_reminder", today.isoformat())
        db.commit()
    return n


def weekly_text(db: sqlite3.Connection, today: date) -> str:
    """Bilan des 7 derniers jours : régularité, leçons vues, mémoire (taux de réussite en révision)."""
    since = (today - timedelta(days=6)).isoformat()
    days = db.execute("SELECT COUNT(*) FROM activity_days WHERE day >= ?", (since,)).fetchone()[0]
    lessons = db.execute("SELECT COUNT(DISTINCT lesson_id) FROM quest_steps WHERE kind = 'lesson' AND done = 1 AND day >= ?",
                         (since,)).fetchone()[0]
    n, ok = db.execute("SELECT COUNT(*), COALESCE(SUM(correct), 0) FROM review_log WHERE day >= ?", (since,)).fetchone()
    mem = f"{round(100 * ok / n)} % de bonnes réponses en révision" if n else "aucune révision"
    goal = min(7, max(days + 1, 4))  # viser un jour de plus, au moins 4
    return f"{days} jour(s) actif(s) sur 7, {lessons} leçon(s), {mem}. Objectif de la semaine : {goal} jours."


def weekly_digest(db: sqlite3.Connection, today: date, *, sender=webpush, hour: int | None = None) -> int:
    """Le dimanche, à l'heure du rappel : bilan de la semaine, une fois par semaine, même si on a déjà travaillé."""
    if today.weekday() != 6 or (hour is not None and hour != remind_hour(db)) or count_subs(db) == 0:
        return 0
    week = f"{today.isocalendar().year}-W{today.isocalendar().week}"
    if _setting(db, "weekly_sent") == week:
        return 0
    n = send_all(db, "Formation · ta semaine", weekly_text(db, today), sender=sender, extra={"url": "/?tab=semaine"})
    if n:
        _put(db, "weekly_sent", week)
        db.commit()
    return n


TP_HOUR = 10  # samedi matin : le moment typique d'une session au PC


def tp_digest(db: sqlite3.Connection, today: date, pending: list[str], *, sender=webpush, hour: int | None = None) -> int:
    """Le samedi matin : les TP mis de côté (leçon vue, TP pas fait) pour la session au PC, une fois par semaine."""
    if today.weekday() != 5 or (hour is not None and hour != TP_HOUR) or not pending or count_subs(db) == 0:
        return 0
    week = f"{today.isocalendar().year}-W{today.isocalendar().week}"
    if _setting(db, "tp_sent") == week:
        return 0
    shown = ", ".join(pending[:4]) + (" …" if len(pending) > 4 else "")
    n = send_all(db, f"Formation · {len(pending)} TP t'attendent", f"Session PC du week-end : {shown}. Ouvre l'appli sur l'ordinateur.",
                 sender=sender, extra={"url": f"/?tab=lecon&lesson={pending[0]}&step=tp"})  # le 1er TP s'ouvre directement
    if n:
        _put(db, "tp_sent", week)
        db.commit()
    return n


SAVER_HOUR = 21  # dernier appel du soir


def streak_saver(db: sqlite3.Connection, today: date, streak: int, *, sender=webpush, hour: int | None = None) -> int:
    """21 h, une série en cours et rien fait aujourd'hui : un second rappel, centré sur le minimum (3 cartes)."""
    if hour is not None and (hour != SAVER_HOUR or remind_hour(db) == SAVER_HOUR):
        return 0
    if streak <= 0 or count_subs(db) == 0 or _setting(db, "saver_last") == today.isoformat():
        return 0
    if db.execute("SELECT 1 FROM activity_days WHERE day = ? UNION SELECT 1 FROM rest_days WHERE day = ?",
                  (today.isoformat(), today.isoformat())).fetchone():
        return 0
    n = send_all(db, f"Formation · ta série de {streak} jours", "Elle s'arrête ce soir. 2 minutes suffisent : 3 cartes.",
                 sender=sender, extra={"url": "/?tab=revisions&sub=cartes&mini=1", "actions": [ACTIONS[1], ACTIONS[0]]})
    if n:
        _put(db, "saver_last", today.isoformat())
        db.commit()
    return n
