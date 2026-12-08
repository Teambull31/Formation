import json
import random
import shutil
import tempfile
from pathlib import Path

from app.content import ModuleError, load_module
from app.progress import Profile, level_for_xp


def build_brief(profile: Profile, topic: str, fmt: str, weak_questions: list[str]) -> str:
    levels = "\n".join(f"- {s} : niveau {level_for_xp(xp)}" for s, xp in sorted(profile.skills.items())) or "- (aucune compétence encore)"
    weak = ", ".join(weak_questions) or "aucune"
    return f"""Génère un module de formation hebdomadaire.

Sujet : {topic}
Format : {fmt}

Niveau par compétence :
{levels}

Notions à renforcer (ids de questions ratées) : {weak}

Structure exacte attendue (un dossier de module) :
- module.json : {{"id", "title", "skill", "lessons": [{{"id", "title", "minutes"}}]}}
  Les ids (module et leçons) ne contiennent que lettres, chiffres, _ et -.
- Pour chaque leçon <id> :
  - lessons/<id>.md : le cours, avec les points clés en **gras** et !!rouge!! (!!texte!! pour l'essentiel à retenir)
  - lessons/<id>.qcm.json : liste de {{"id", "text", "options", "answer", "explain", "remedial_lesson_id"}}
    (answer = index de la bonne option ; ids de questions uniques ; remedial_lesson_id = id d'une leçon du module ou null ;
    options de longueur et de précision comparables : la bonne réponse ne doit pas se reconnaître à sa longueur)
  - lessons/<id>.tp/tp.json et lessons/<id>.tp/check.sh : le TP (tp.json : id, title, instructions_md, check, hints (au moins un), timeout_s, workspace)
  - lessons/<id>.debug/ : l'exercice de débug, obligatoire dès qu'il y a un TP : debug.json ({{"title", "file", "symptom", "seen_in", "hints"}}),
    casse (le fichier avec 1 à 3 pannes) et repare (le même fichier réparé). Chaque panne doit avoir été montrée dans la leçon :
    seen_in est un extrait EXACT du cours (un bloc FAUX/JUSTE ou un !!piège!!). symptom reproduit ce qu'afficherait l'outil
    (erreur, comportement observé) sans donner la correction ; hints : 3 indices, du plus vague à la solution.

Les vérifications scriptées (check.sh) décident seules de la réussite d'un TP : elles doivent être déterministes et sans intervention humaine.
N'inclus aucune donnée réelle : pas de données personnelles ni professionnelles dans le contenu (noms, entreprises, hôtes, identifiants, secrets).
"""


def balance_answers(questions: list[dict], seed: str) -> None:
    """Répartit la bonne réponse sur toutes les positions, en place. Le contenu généré la met presque toujours en 2e
    (« B » : 100 % du module projet, 91 % d'ansible) et on finissait par la deviner sans savoir. Tirage reproductible."""
    rng = random.Random(seed)
    targets = [k % 4 for k in range(len(questions))]
    rng.shuffle(targets)
    for q, t in zip(questions, targets):
        others = [o for i, o in enumerate(q["options"]) if i != q["answer"]]
        rng.shuffle(others)
        t %= len(q["options"])
        q["options"], q["answer"] = others[:t] + [q["options"][q["answer"]]] + others[t:], t


def balance_module(mod_dir: Path) -> None:
    """balance_answers sur tous les QCM du module à la fois (équilibre du module, pas de chaque leçon de 5 questions)."""
    files = sorted((Path(mod_dir) / "lessons").glob("*.qcm.json"))
    raw = {f: f.read_text(encoding="utf-8") for f in files}
    data = {f: json.loads(raw[f]) for f in files}
    balance_answers([q for f in files for q in data[f]], seed=Path(mod_dir).name)
    for f in files:
        f.write_text(json.dumps(data[f], ensure_ascii=False, indent=1) + ("\n" if raw[f].endswith("\n") else ""), encoding="utf-8")


def import_module(src: Path, dest_root: Path) -> Path:
    src, dest_root = Path(src), Path(dest_root)
    module = load_module(src)  # ModuleError propagates before anything is created
    links = [p for p in src.rglob("*") if p.is_symlink()]
    if links:
        raise ModuleError([f"symlink interdit: {p}" for p in links])
    dest_root.mkdir(parents=True, exist_ok=True)
    dest_root = dest_root.resolve()
    final = dest_root / module.id
    if final.is_symlink():
        raise ModuleError([f"destination symlink interdite: {final}"])
    mine = {les.tp.id for les in module.lessons if les.tp}
    for d in sorted(dest_root.glob("*/")):
        if d.name.startswith(".") or not d.is_dir() or d == final:
            continue
        try:
            taken = mine & {les.tp.id for les in load_module(d).lessons if les.tp}
        except ModuleError:
            continue
        if taken:  # find_tp prend le premier : un module importé ne doit pas redéclarer (et affaiblir, ex. local_only) un TP existant
            raise ModuleError([f"id de TP déjà pris par le module {d.name}: {', '.join(sorted(taken))}"])
    tmp = Path(tempfile.mkdtemp(dir=dest_root, prefix=".import-"))
    try:
        staged = tmp / module.id
        shutil.copytree(src, staged, symlinks=False)
        balance_module(staged)  # la copie, pas la source : bonnes réponses réparties sur toutes les positions
        if final.exists():
            shutil.rmtree(final)
        staged.rename(final)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    return final
