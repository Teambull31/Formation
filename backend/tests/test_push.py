import json
from datetime import date, timedelta

import pytest
from pywebpush import WebPushException

from app import push
from app.db import connect

OK_URL = "https://fcm.googleapis.com/fcm/send/abc"
SUB = {"endpoint": OK_URL, "keys": {"p256dh": "BPk", "auth": "au"}}


@pytest.fixture
def db(tmp_path):
    return connect(str(tmp_path / "t.db"))


@pytest.mark.parametrize("url,ok", [
    (OK_URL, True),
    ("https://updates.push.services.mozilla.com/wpush/v2/x", True),
    ("https://web.push.apple.com/Q", True),
    ("http://fcm.googleapis.com/x", False),            # not https
    ("https://evil.com/fcm.googleapis.com", False),    # host only in the path
    ("https://fcm.googleapis.com.evil.com/x", False),  # look-alike host
    ("https://169.254.169.254/latest", False),         # cloud metadata
    ("https://user@fcm.googleapis.com/x", False),
    ("https://fcm.googleapis.com:8443/x", False),
])
def test_endpoint_allowlist(url, ok):
    assert push.endpoint_ok(url) is ok


def test_vapid_created_once_and_stable(db):
    _, k1 = push.vapid(db)
    _, k2 = push.vapid(db)
    assert k1 == k2 and len(k1) == 87  # 65-byte uncompressed point, base64url without padding


def test_send_prunes_gone_subscriptions(db):
    push.subscribe(db, SUB)
    push.subscribe(db, {**SUB, "endpoint": "https://fcm.googleapis.com/fcm/send/ok"})
    calls = []

    class Gone:
        status_code = 410

    def sender(sub, **kw):
        calls.append(json.loads(kw["data"]))
        if sub["endpoint"] == OK_URL:
            raise WebPushException("gone", response=Gone())

    assert push.send_all(db, "T", "B", sender=sender) == 1
    assert push.count_subs(db) == 1 and calls[0] == {"title": "T", "body": "B"}


def test_network_error_keeps_subscription(db):
    push.subscribe(db, SUB)

    def sender(*a, **k):
        raise OSError("offline")

    assert push.send_all(db, "T", "B", sender=sender) == 0 and push.count_subs(db) == 1


def test_forged_endpoint_in_db_is_never_called(db):
    db.execute("INSERT INTO push_subs VALUES ('https://169.254.169.254/x', 'a', 'b')")
    db.commit()
    assert push.send_all(db, "T", "B", sender=lambda *a, **k: pytest.fail("called")) == 0


def test_reminder_rules(db):
    today = date(2026, 10, 23)
    sent = []
    sender = lambda *a, **k: sent.append(1)  # noqa: E731
    assert push.remind(db, today, 3, sender=sender) == 0  # nobody subscribed
    push.subscribe(db, SUB)
    db.execute("INSERT INTO activity_days VALUES ('2026-10-23')")
    db.commit()
    assert push.remind(db, today, 3, sender=sender) == 0  # already worked today
    db.execute("DELETE FROM activity_days")
    db.execute("INSERT INTO rest_days VALUES ('2026-10-23')")
    db.commit()
    assert push.remind(db, today, 3, sender=sender) == 0  # announced rest
    db.execute("DELETE FROM rest_days")
    db.commit()
    assert push.remind(db, today, 3, sender=sender) == 1
    assert push.remind(db, today, 3, sender=sender) == 0  # once a day
    assert push.remind(db, date(2026, 10, 24), 3, sender=sender) == 1  # next day again
    assert len(sent) == 2


def test_failed_send_does_not_burn_the_day(db):
    push.subscribe(db, SUB)

    def sender(*a, **k):
        raise OSError("offline")

    assert push.remind(db, date(2026, 10, 23), 0, sender=sender) == 0
    assert push.remind(db, date(2026, 10, 23), 0, sender=lambda *a, **k: None) == 1


# ---- API ----

def test_api_key_subscribe_unsubscribe(client):
    k = client.get("/api/push/key").json()
    assert len(k["key"]) == 87 and k["subscribed"] is False
    assert client.post("/api/push/subscribe", json=SUB).status_code == 200
    assert client.get("/api/push/key").json()["subscribed"] is True
    assert client.post("/api/push/unsubscribe", json={"endpoint": OK_URL}).status_code == 200
    assert client.get("/api/push/key").json()["subscribed"] is False


def test_api_rejects_unknown_push_service(client):
    bad = {**SUB, "endpoint": "https://169.254.169.254/x"}
    assert client.post("/api/push/subscribe", json=bad).status_code == 422
    assert client.post("/api/push/subscribe", json={"endpoint": OK_URL}).status_code == 422


def test_api_test_without_subscription_is_503(client):
    assert client.post("/api/push/test").status_code == 503


def test_reminder_only_at_chosen_hour(db):
    sent = []
    push.subscribe(db, SUB)
    sender = lambda *a, **k: sent.append(1)  # noqa: E731
    assert push.remind(db, date(2026, 10, 23), 0, sender=sender, hour=18) == 0  # défaut : 19 h
    assert push.remind(db, date(2026, 10, 23), 0, sender=sender, hour=19) == 1
    db.execute("INSERT OR REPLACE INTO settings(key, value) VALUES ('remind_hour', '7')")
    assert push.remind(db, date(2026, 10, 24), 0, sender=sender, hour=7) == 1


def test_reminder_carries_question_url_and_actions(db):
    import json as _json
    push.subscribe(db, SUB)
    sent = []
    push.remind(db, date(2026, 10, 23), 0, sender=lambda *a, **k: sent.append(_json.loads(k["data"])), question="Où vit un workflow ?")
    assert sent[0]["title"].endswith("question du jour") and sent[0]["body"].startswith("Où vit un workflow ?")
    assert sent[0]["url"] == "/?tab=revisions" and [a["action"] for a in sent[0]["actions"]] == ["ecoute", "mini"]


def test_question_reminder_opens_the_capped_session_when_a_lesson_waits(db):
    import json as _json
    push.subscribe(db, SUB)
    db.execute("INSERT INTO cards(card_id, box, due, intro) VALUES ('c1', 1, '2026-10-01', '2026-09-30')")
    sent = []
    push.remind(db, date(2026, 10, 23), 0, sender=lambda *a, **k: sent.append(_json.loads(k["data"])),
                question="Où vit un workflow ?", next_lesson="Workflows réutilisables")
    # le lien démarre la séance (révisions plafonnées → cartes → leçon), pas toute la pile due
    assert sent[0]["url"] == "/?tab=revisions&seance=normal" and "puis la leçon" in sent[0]["body"]
    # la panne du jour aussi : l'exercice, puis « Continuer la séance » vers les révisions plafonnées et la leçon
    push.remind(db, date(2026, 10, 24), 0, sender=lambda *a, **k: sent.append(_json.loads(k["data"])),
                panne="la CI qui ne démarre jamais", next_lesson="Workflows réutilisables")
    assert sent[1]["url"] == "/?tab=revisions&sub=debug&seance=normal"


def test_question_of_day_reads_due_question(db, tmp_path):
    import shutil
    from pathlib import Path
    from app.notify import question_of_day
    from app.review import record_answer
    shutil.copytree(Path(__file__).parent / "fixtures" / "demo_module", tmp_path / "modules" / "demo")
    qid = _json_first_qid(tmp_path)
    assert question_of_day(db, tmp_path, date(2026, 1, 2)) is None
    record_answer(db, qid, False, date(2026, 1, 1))  # l1, pas encore lue : erreur d'examen
    record_answer(db, "q3", False, date(2026, 1, 1))  # l2
    assert question_of_day(db, tmp_path, date(2026, 1, 2)) is None  # aucune des deux leçons n'est vue
    db.execute("INSERT INTO quest_steps(day, kind, lesson_id, done) VALUES ('2026-01-01', 'lesson', 'l2', 1)")
    db.commit()
    assert question_of_day(db, tmp_path, date(2026, 1, 2)) == "Que faut-il éviter ?"  # q3, même si q1 est due avant


def _json_first_qid(root):
    import json as _json
    return _json.loads((root / "modules" / "demo" / "lessons" / "l1.qcm.json").read_text())[0]["id"]


def test_weekly_digest_on_sunday_once(db):
    import json as _json
    push.subscribe(db, SUB)
    sun = date(2026, 11, 29)
    db.executemany("INSERT INTO activity_days VALUES (?)", [("2026-11-24",), ("2026-11-26",), ("2026-11-29",)])
    db.executemany("INSERT INTO review_log(day, correct) VALUES (?, ?)", [("2026-11-26", 1)] * 3 + [("2026-11-26", 0)])
    sent = []
    s = lambda *a, **k: sent.append(_json.loads(k["data"]))  # noqa: E731
    assert push.weekly_digest(db, date(2026, 11, 28), sender=s) == 0  # samedi
    assert push.weekly_digest(db, sun, sender=s, hour=8) == 0  # pas l'heure choisie (19 h)
    assert push.weekly_digest(db, sun, sender=s, hour=19) == 1
    assert push.weekly_digest(db, sun, sender=s, hour=19) == 0  # une fois par semaine
    assert sent[0]["body"].startswith("3 jour(s) actif(s) sur 7") and "75 %" in sent[0]["body"] and "4 jours" in sent[0]["body"]
    assert sent[0]["url"] == "/?tab=semaine"


def test_tp_digest_saturday_morning_once(db):
    import json as _json
    push.subscribe(db, SUB)
    sent = []
    s = lambda *a, **k: sent.append(_json.loads(k["data"]))  # noqa: E731
    sat = date(2026, 11, 28)
    assert push.tp_digest(db, sat, [], sender=s, hour=10) == 0  # rien en attente
    assert push.tp_digest(db, date(2026, 11, 27), ["ci3"], sender=s, hour=10) == 0  # vendredi
    assert push.tp_digest(db, sat, ["ci3"], sender=s, hour=9) == 0
    assert push.tp_digest(db, sat, ["ci3", "ci5"], sender=s, hour=10) == 1
    assert push.tp_digest(db, sat, ["ci3", "ci5"], sender=s, hour=10) == 0
    assert sent[0]["title"].endswith("2 TP t'attendent") and "ci3, ci5" in sent[0]["body"]
    assert sent[0]["url"] == "/?tab=lecon&lesson=ci3&step=tp"


def test_streak_saver_at_21h_only_if_streak_and_nothing_done(db):
    import json as _json
    push.subscribe(db, SUB)
    sent = []
    s = lambda *a, **k: sent.append(_json.loads(k["data"]))  # noqa: E731
    d = date(2026, 11, 26)
    assert push.streak_saver(db, d, 0, sender=s, hour=21) == 0  # pas de série à perdre
    assert push.streak_saver(db, d, 3, sender=s, hour=20) == 0
    assert push.streak_saver(db, d, 3, sender=s, hour=21) == 1
    assert push.streak_saver(db, d, 3, sender=s, hour=21) == 0  # une fois par soir
    assert sent[0]["url"].endswith("mini=1") and sent[0]["actions"][0]["action"] == "mini"
    db.execute("INSERT INTO activity_days VALUES ('2026-11-27')")
    assert push.streak_saver(db, date(2026, 11, 27), 4, sender=s, hour=21) == 0  # déjà travaillé


def test_reminder_counts_due_reviews(db):
    import json as _json
    push.subscribe(db, SUB)
    sent = []
    s = lambda *a, **k: sent.append(_json.loads(k["data"]))  # noqa: E731
    d = date(2026, 11, 26)
    db.execute("INSERT INTO mistakes(question_id, box, due) VALUES ('q1', 0, '2026-11-25'), ('q2', 1, '2026-11-26'), ('q3', 2, '2026-12-01')")
    db.execute("INSERT INTO cards(card_id, box, due, intro) VALUES ('c1', 1, '2026-11-26', '2026-11-20')")
    assert push.remind(db, d, 4, sender=s) == 1
    assert "Ta série de 4 jours t'attend : 3 révision(s) en attente, ≈ 2 min." in sent[0]["body"]
    db.execute("INSERT INTO mistakes(question_id, box, due) SELECT 'm' || value, 0, '2026-11-26' FROM json_each('[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20]')")
    assert push.remind(db, date(2026, 11, 27), 4, sender=s, next_lesson="Workflows réutilisables") == 1
    assert "15 révision(s) (≈ 8 min) puis la leçon « Workflows réutilisables »" in sent[1]["body"]
    db.execute("INSERT INTO review_log(day, correct) SELECT '2026-11-26', 1 FROM json_each('[1,2,3,4,5,6,7,8,9,10]')")  # la veille
    db.execute("DELETE FROM settings WHERE key = 'last_reminder'")
    assert push.remind(db, date(2026, 11, 27), 4, sender=s, next_lesson="Workflows réutilisables") == 1
    assert "8 révision(s) (≈ 4 min) puis la leçon" in sent[2]["body"]  # 10/10 justes : la séance va plus vite à la leçon


def test_next_lesson_follows_module_of_last_lesson_done(db):
    from types import SimpleNamespace as N
    from app.notify import next_lesson
    mods = [N(lessons=[N(id="l1", title="Un"), N(id="l2", title="Deux")]),
            N(lessons=[N(id="ci1", title="CI 1"), N(id="ci2", title="CI 2"), N(id="ci3", title="CI 3")])]
    assert next_lesson(db, mods) is None
    db.execute("INSERT INTO quest_steps VALUES ('2026-11-21', 'lesson', 'ci1', 1), ('2026-11-22', 'lesson', 'ci2', 1)")
    assert next_lesson(db, mods).title == "CI 3"


def test_reminder_alternates_question_and_panne_of_the_day(db):
    import json as _json
    push.subscribe(db, SUB)
    sent = []
    s = lambda *a, **k: sent.append(_json.loads(k["data"]))  # noqa: E731
    odd = next(date(2026, 12, d) for d in (8, 9) if date(2026, 12, d).toordinal() % 2)
    push.remind(db, odd, 0, sender=s, question="Où vit un workflow ?", panne="la CI qui ne démarre jamais")
    assert sent[0]["title"] == "Formation · panne du jour" and sent[0]["url"] == "/?tab=revisions&sub=debug"
    assert sent[0]["body"].startswith("« la CI qui ne démarre jamais » : un fichier cassé à réparer, 2 min.")
    push.remind(db, odd + timedelta(days=1), 0, sender=s, question="Où vit un workflow ?", panne="la CI")
    assert sent[1]["title"].endswith("question du jour")  # le lendemain : la question
    push.remind(db, odd + timedelta(days=2), 0, sender=s, panne="la CI")
    assert sent[2]["url"] == "/?tab=revisions&sub=debug"  # pas de question : la panne, quel que soit le jour


def test_panne_of_day_is_first_unrepaired_of_a_read_lesson(db):
    from types import SimpleNamespace as N
    from app.notify import panne_of_day
    mods = [N(lessons=[N(id="ci1", debug=N(title="la CI")), N(id="ci2", debug=N(title="le déploiement")), N(id="ci3", debug=None)])]
    assert panne_of_day(db, mods) is None  # rien de lu
    db.execute("INSERT INTO quest_steps VALUES ('2026-11-21', 'lesson', 'ci1', 1), ('2026-11-22', 'lesson', 'ci2', 1)")
    assert panne_of_day(db, mods) == "la CI"
    db.execute("INSERT INTO settings(key, value) VALUES ('debug_passed:ci1', '1')")
    assert panne_of_day(db, mods) == "le déploiement"
