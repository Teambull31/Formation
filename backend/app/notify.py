"""Rappel quotidien, à lancer par un timer : `python -m app.notify` (FORMATION_DB comme l'appli)."""
import os
from datetime import datetime
from zoneinfo import ZoneInfo
from pathlib import Path

from app.content import ModuleError, load_module
from app.db import connect
from app.plan import load_plan, today_line
from app.push import remind, streak_saver, tp_digest, weekly_digest
from app.quests import current_streak, pending_tps
from app.review import due_reviews, studied_lessons


def modules(content: Path) -> list:
    out = []
    for d in sorted((content / "modules").glob("*/")):
        try:
            out.append(load_module(d))
        except ModuleError:
            continue
    return out


def question_of_day(db, content: Path, today) -> str | None:
    """Texte de la première question due d'une leçon déjà vue, ou None : une question d'examen sur une leçon
    pas encore lue (k4 en plein module CI) ne se retrouve pas, elle ne ferait pas réviser en lisant le rappel."""
    due = due_reviews(db, today)
    if not due:
        return None
    seen = studied_lessons(db)
    texts = {q.id: q.text for mod in modules(content) for les in mod.lessons if les.id in seen for q in les.qcm}
    return next((texts[qid] for qid in due if qid in texts), None)


def next_lesson(db, mods: list):
    """Leçon suivante dans le module de la dernière leçon terminée (la quête suit ce module), ou None."""
    last = db.execute("SELECT lesson_id FROM quest_steps WHERE kind = 'lesson' AND done = 1 ORDER BY day DESC, rowid DESC LIMIT 1").fetchone()
    done = {r[0] for r in db.execute("SELECT lesson_id FROM quest_steps WHERE kind = 'lesson' AND done = 1")}
    for m in mods:
        if last and any(les.id == last[0] for les in m.lessons):
            return next((les for les in m.lessons if les.id not in done), None)
    return None


def panne_of_day(db, mods: list) -> str | None:
    """Titre de la première panne d'une leçon lue pas encore réparée : de quoi varier le rappel."""
    done = {r[0] for r in db.execute("SELECT lesson_id FROM quest_steps WHERE kind = 'lesson' AND done = 1")}
    return next((les.debug.title for m in mods for les in m.lessons if les.id in done and les.debug
                 and not db.execute("SELECT 1 FROM settings WHERE key = ?", (f"debug_passed:{les.id}",)).fetchone()), None)


def main() -> int:
    db = connect(os.environ.get("FORMATION_DB", str(Path.home() / ".formation" / "formation.db")))
    now = datetime.now(ZoneInfo(os.environ.get("FORMATION_TZ", "Europe/Paris")))
    today = now.date()
    content = Path(os.environ.get("FORMATION_CONTENT", Path(__file__).resolve().parents[2] / "content"))
    try:
        line = today_line(db, load_plan(content), today)
    except (OSError, ValueError):  # plan illisible : le rappel part quand même
        line = None
    mods = modules(content)
    nxt = next_lesson(db, mods)
    n = remind(db, today, current_streak(db, today), plan_line=line, hour=now.hour,
               question=question_of_day(db, content, today), next_lesson=nxt.title if nxt else None,
               panne=panne_of_day(db, mods))
    n += weekly_digest(db, today, hour=now.hour)
    n += streak_saver(db, today, current_streak(db, today), hour=now.hour)
    n += tp_digest(db, today, [lid for m in modules(content) for lid in pending_tps(db, m)], hour=now.hour)
    print(f"{n} notification(s) envoyée(s)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
