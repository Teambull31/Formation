"""Exercices de débug : comparaison statique du fichier réparé."""
from app.content import Debug
from app.debug import check

FIXED = """\
on:
  push:
    branches: [main]
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/setup-python@v5
        with:
          python-version: "3.10"
"""


def dbg(file="ci.yml", fixed=FIXED):
    return Debug("t", file, "s", "vu", ["h"], "", fixed)


def test_yaml_fixed_passes_whatever_comments_and_quotes():
    ok, _ = check(dbg(), FIXED.replace("[main]", "['main']  # branche") + "\n# fin\n")
    assert ok


def test_yaml_unparsable_reports_line():
    ok, out = check(dbg(), FIXED.replace("  test:", "  test:\n\tfoo: 1"))
    assert not ok and "tabulation" in out


def test_yaml_number_instead_of_string():
    ok, out = check(dbg(), FIXED.replace('"3.10"', "3.10"))
    assert not ok and "python-version" in out


def test_yaml_wrong_indentation_points_to_key():
    ok, out = check(dbg(), FIXED.replace("          python", "        python"))
    assert not ok and "steps[0].python-version" in out


def test_text_ignores_blank_lines_comments_and_spaces():
    fixed = "FROM python:3.12-slim\nCOPY . /app\nCMD [\"python\", \"app.py\"]\n"
    assert check(dbg("Dockerfile", fixed), "# image\nFROM  python:3.12-slim\n\nCOPY . /app\nCMD [\"python\", \"app.py\"]")[0]
    ok, out = check(dbg("Dockerfile", fixed), fixed.replace("COPY . /app", "COPY . /ap"))
    assert not ok and "ligne 2" in out


def test_python_indentation_counts():
    fixed = "def f():\n    return 1\n"
    assert not check(dbg("a.py", fixed), "def f():\nreturn 1\n")[0]


def test_debug_endpoint_works_from_phone_and_awards_xp_once(tmp_path):
    import json
    from tests.conftest import app_client

    c = app_client(tmp_path, "192.168.1.20")  # téléphone : rien n'est exécuté, donc ouvert
    d = tmp_path / "content" / "modules" / "demo" / "lessons" / "l1.debug"
    d.mkdir()
    seen = (d.parent / "l1.md").read_text(encoding="utf-8").split("\n")[0]
    (d / "debug.json").write_text(json.dumps({"title": "t", "file": "ci.yml", "symptom": "s", "seen_in": seen, "hints": ["h"]}))
    (d / "casse").write_text(FIXED.replace('"3.10"', "3.10"))
    (d / "repare").write_text(FIXED)
    les = c.get("/api/lesson/l1").json()
    assert les["debug"]["broken"].count("3.10") == 1 and "repare" not in str(les)
    xp = lambda: c.get("/api/team").json()["xp"]
    before = xp()
    assert c.post("/api/debug/l1", json={"text": les["debug"]["broken"]}).json()["passed"] is False
    import sqlite3
    fails = sqlite3.connect(tmp_path / "f.db").execute("SELECT value FROM settings WHERE key = 'debug_fails:l1'").fetchone()
    assert fails == ("1",)  # essai raté compté : mesure de la difficulté
    cards = lambda: c.get("/api/cards").json()["total"]
    n = cards()
    first = c.post("/api/debug/l1", json={"text": FIXED}).json()
    assert (first["passed"], first["xp"]) == (True, 30)
    assert cards() == n + 1  # la panne réparée devient une carte à revoir
    again = c.post("/api/debug/l1", json={"text": FIXED}).json()
    assert (again["passed"], again["xp"]) == (True, 0)  # une seule fois par leçon
    assert cards() == n + 1
    assert xp() == before + 30


def test_debug_list_only_lessons_already_read(tmp_path):
    import json
    from tests.conftest import app_client

    c = app_client(tmp_path, "192.168.1.20")
    d = tmp_path / "content" / "modules" / "demo" / "lessons" / "l1.debug"
    d.mkdir()
    seen = (d.parent / "l1.md").read_text(encoding="utf-8").split("\n")[0]
    (d / "debug.json").write_text(json.dumps({"title": "t", "file": "ci.yml", "symptom": "s", "seen_in": seen, "hints": ["h"]}))
    (d / "casse").write_text(FIXED.replace('"3.10"', "3.10"))
    (d / "repare").write_text(FIXED)
    assert c.get("/api/debug").json() == []  # leçon pas lue : sa panne n'est pas encore proposée
    c.post("/api/quest/step", json={"kind": "lesson", "lesson_id": "l1"})
    [item] = c.get("/api/debug").json()
    assert (item["lesson_id"], item["passed"], item["file"]) == ("l1", False, "ci.yml")
    assert set(item) == {"lesson_id", "lesson_title", "passed", "title", "file", "symptom", "seen_in", "hints", "broken"}  # pas la réponse
    c.post("/api/debug/l1", json={"text": FIXED})
    assert c.get("/api/debug").json()[0]["passed"] is True


def test_github_actions_equivalent_forms_accepted_but_not_elsewhere():
    fixed = "on:\n  pull_request:\njobs:\n  deploy:\n    needs: test\n"
    alt = "on:\n  pull_request: {}\njobs:\n  deploy:\n    needs: [test]\n"  # la leçon ci2 montre needs: [test, lint]
    assert check(dbg(".github/workflows/ci.yml", fixed), alt)[0]
    assert not check(dbg("k8s/deploy.yaml", "args: [x]\n"), "args: x\n")[0]  # Kubernetes veut une liste


def test_quest_suggests_first_unrepaired_debug_of_a_read_lesson(tmp_path):
    import json
    from tests.conftest import app_client

    c = app_client(tmp_path, "192.168.1.20")
    d = tmp_path / "content" / "modules" / "demo" / "lessons" / "l1.debug"
    d.mkdir()
    seen = (d.parent / "l1.md").read_text(encoding="utf-8").split("\n")[0]
    (d / "debug.json").write_text(json.dumps({"title": "la CI", "file": "ci.yml", "symptom": "s", "seen_in": seen, "hints": ["h"]}))
    (d / "casse").write_text(FIXED.replace('"3.10"', "3.10"))
    (d / "repare").write_text(FIXED)
    kinds = lambda: [s for s in c.get("/api/quest").json()["suggestions"] if s["kind"] == "debug"]
    assert kinds() == []  # leçon pas lue : rien
    c.post("/api/quest/step", json={"kind": "lesson", "lesson_id": "l1"})
    assert kinds() == [{"kind": "debug", "id": "l1", "label": "Répare la panne « la CI » (l1, 2 min)"}]
    c.post("/api/debug/l1", json={"text": FIXED})
    assert kinds() == []  # réparée : la suggestion part
