"""Contrôle des exercices de débug : le fichier réparé par l'apprenant est comparé à la version juste.

Rien n'est exécuté : YAML et JSON sont comparés après lecture (commentaires, guillemets et espaces
superflus ne comptent pas), le reste ligne à ligne (lignes vides et commentaires ignorés).
Une seule piste à la fois : la première différence, comme un outil qui s'arrête à la première erreur.
"""
import difflib
import json
from pathlib import PurePath

from app.content import Debug
from app.mini_yaml import YamlError, load_all

INDENTED = {".py", ".mk"}  # l'indentation y fait partie du sens
SLASH_COMMENTS = {".c", ".cpp", ".h", ".hpp", ".ino", ".js", ".ts", ".tf", ".hcl"}


def _first_diff(got, want, path: str) -> str | None:
    if not path and isinstance(got, list) and isinstance(want, list) and len(got) == len(want) == 1:
        got, want = got[0], want[0]  # un seul play, un seul élément : pas de « [0]. » dans les pistes
    if isinstance(want, dict) and isinstance(got, dict):
        for k in want:
            if k not in got:
                return f"il manque « {path}{k} » (ou il n'est pas au bon niveau d'indentation)"
        for k in got:
            if k not in want:
                return f"« {path}{k} » n'a rien à faire là (mauvais niveau d'indentation ? mauvais nom ?)"
        for k in want:
            if r := _first_diff(got[k], want[k], f"{path}{k}."):
                return r
        return None
    where = path.rstrip(".") or "le document"
    if isinstance(want, list) and isinstance(got, list):
        if len(got) != len(want):
            return f"« {where} » devrait avoir {len(want)} élément(s), il en a {len(got)}"
        for i, (g, w) in enumerate(zip(got, want)):
            if r := _first_diff(g, w, f"{path.rstrip('.')}[{i}]."):
                return r
        return None
    if type(got) is not type(want) or got != want:
        if type(got) is not type(want) and str(got) == str(want):
            return f"« {where} » : bonne valeur, mauvais type (guillemets ?)"
        return f"« {where} » n'a pas la bonne valeur"
    return None


def _lines(text: str, ext: str) -> list[tuple[int, str]]:
    out = []
    for n, raw in enumerate(text.splitlines(), 1):
        s = raw.strip()
        if not s or s.startswith("#") or (ext in SLASH_COMMENTS and s.startswith("//")):
            continue
        indent = raw[: len(raw) - len(raw.lstrip())].expandtabs(4) if ext in INDENTED else ""
        out.append((n, indent + " ".join(s.split())))
    return out


def _gha(x):
    """Formes que GitHub Actions lit pareil : `needs: test` = `needs: [test]`, `pull_request:` = `pull_request: {}`."""
    if isinstance(x, dict):
        return {k: {} if v is None else _gha(v) for k, v in x.items()}
    if isinstance(x, list):
        return x[0] if len(x) == 1 and not isinstance(x[0], (dict, list)) else [_gha(v) for v in x]
    return x


def check(dbg: Debug, text: str) -> tuple[bool, str]:
    name = PurePath(dbg.file).name
    ext = PurePath(name).suffix.lower()
    if ext in (".yml", ".yaml", ".json"):
        try:
            got = json.loads(text) if ext == ".json" else load_all(text)
        except (YamlError, ValueError) as e:
            return False, f"{name} : le fichier ne se lit même pas.\n{e}"
        want = json.loads(dbg.fixed) if ext == ".json" else load_all(dbg.fixed)
        if ".github/" in dbg.file or name in ("action.yml", "action.yaml"):  # pas Kubernetes : lui exige la liste
            got, want = _gha(got), _gha(want)
        if ext == ".json" or len(got) != len(want):
            r = _first_diff(got, want, "")
        else:  # un document après l'autre, comme kubectl apply
            r = next((f"{f'document {i} sur {len(want)}, ' if len(want) > 1 else ''}{d}"
                      for i, (g, w) in enumerate(zip(got, want), 1) if (d := _first_diff(g, w, ""))), None)
        if r is None:
            return True, f"{name} : réparé. C'est exactement la panne vue dans la leçon."
        return False, f"{name} : se lit, mais ne marche pas encore.\nPiste : {r}."
    got, want = _lines(text, ext), _lines(dbg.fixed, ext)
    ops = [op for op in difflib.SequenceMatcher(None, [g for _, g in got], [w for _, w in want], autojunk=False).get_opcodes()
           if op[0] != "equal"]
    if not ops:
        return True, f"{name} : réparé. C'est exactement la panne vue dans la leçon."
    i = ops[0][1]
    line = got[i][0] if i < len(got) else (got[-1][0] + 1 if got else 1)
    return False, f"{name} : ne marche pas encore ({len(ops)} endroit(s) à revoir).\nPiste : regarde vers la ligne {line}."
