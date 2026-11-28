"""RL Career Hub community patcher.

Applies small in-place patches to resources/app.asar of an installed RL Career Hub.
Every patch keeps app.asar exactly the same size, so nothing else in the archive moves.
The unmodified file is kept as app.asar.bak; run with --restore to put it back.

Usage:  python patcher.py "<RL Career Hub install folder>" [--restore]
(patch.bat runs this with the Python that ships inside RL Career Hub, so nothing needs installing.)
"""
import os
import re
import shutil
import sys


# --------------------------------------------------------------------------- helpers

def find_function(text, name):
    """Return (start, end) of a top-level `function name(` up to the next `function `."""
    marker = 'function %s(' % name
    start = text.find(marker)
    if start < 0 or text.find(marker, start + 1) >= 0:
        raise PatchError('%s() not found exactly once (app version not supported?)' % name)
    end = text.find('function ', start + len(marker))
    return start, end


def shrink_literals(js):
    """Rewrite literals to shorter equivalents to make room: 0x1f -> 31, !![] -> !0, ![] -> !1."""
    js = re.sub(r'(?<![\w$.])0x([0-9a-f]+)\b', lambda m: str(int(m.group(1), 16)), js)
    return js.replace('!![]', '!0').replace('![]', '!1')


def replace_once(js, old, new):
    if js.count(old) != 1:
        raise PatchError('expected code not found exactly once: %s...' % old[:60])
    return js.replace(old, new)


def fit(original, patched):
    """Pad `patched` with spaces after its first `{` so it is exactly as long as `original`."""
    slack = len(original) - len(patched)
    if slack < 0:
        raise PatchError('patched code is %d bytes too long' % -slack)
    brace = patched.index('{') + 1
    return patched[:brace] + ' ' * slack + patched[brace:]


class PatchError(Exception):
    pass


# --------------------------------------------------------------------------- patches
# Each patch: (id, description, marker_in_patched_code, apply(text) -> text)

def patch_sim_best_grade(text):
    """Simulated drill = your best grade from real (played) runs on that drill map; else the normal roll."""
    start, end = find_function(text, 'simulateDrill')
    fn = text[start:end]
    out = fn
    out = replace_once(out, r"'Drills\x20are\x20part\x20of\x20a\x20player\x20career.'",
                       "'Drills are part of a player career.'")
    out = replace_once(out, r"'You\x20do\x20not\x20have\x20that\x20drill\x20yet.'",
                       "'You do not have that drill yet.'")
    out = replace_once(
        out,
        "_0x94f47f=((_0x299805?_0x299805[_0xd4defa(0x5bc)]:0x3c)-0x37)/0x28-SIM_DIFF[_0x548152[_0xd4defa(0x287)]]"
        "+SIM_LIFT+(_0x587c6d()+_0x587c6d()+_0x587c6d()-1.5)*0.2,"
        "_0x182573=_0x94f47f>=0.75?'A':_0x94f47f>=0.55?'B':_0x94f47f>=0.35?'C':_0x94f47f>=0.15?'D':'F',",
        "s=((_0x299805?_0x299805[_0xd4defa(0x5bc)]:60)-55)/40-SIM_DIFF[_0x548152[_0xd4defa(0x287)]]"
        "+SIM_LIFT+(_0x587c6d()+_0x587c6d()+_0x587c6d()-1.5)*.2,"
        "_0x182573=(_0x98cb61[_0xd4defa(0x487)]||[]).filter(e=>e&&e.map==_0x548152.id&&!e.simulated"
        "&&DRILL_PAY[e.grade]).map(e=>e.grade).sort()[0]||(s>=.75?'A':s>=.55?'B':s>=.35?'C':s>=.15?'D':'F'),",
    )
    out = fit(fn, shrink_literals(out))
    return text[:start] + out + text[end:]


PATCHES = [
    ('sim-best-grade',
     'Simulating a drill gives your best grade from played runs on that drill map',
     '.simulated&&DRILL_PAY[e.grade]',
     patch_sim_best_grade),
]


# --------------------------------------------------------------------------- main

def main(argv):
    args = [a for a in argv if not a.startswith('--')]
    restore = '--restore' in argv
    if not args:
        print(__doc__)
        return 2
    install = args[0].strip().strip('"')
    asar = os.path.join(install, 'resources', 'app.asar')
    bak = asar + '.bak'
    if not os.path.isfile(asar):
        print('Could not find %s\nPoint this at the RL Career Hub install folder (the one with "RL Career Hub.exe").' % asar)
        return 1

    try:
        if restore:
            if not os.path.isfile(bak):
                print('No backup (app.asar.bak) found - nothing to restore.')
                return 1
            shutil.copyfile(bak, asar)
            print('Restored the original app.asar.')
            return 0

        with open(asar, 'rb') as f:
            data = f.read()
        text = data.decode('latin-1')  # byte-for-byte round trip

        todo = [p for p in PATCHES if p[2] not in text]
        for pid, desc, marker, _ in PATCHES:
            print('  [%s] %s: %s' % ('already applied' if marker in text else 'applying', pid, desc))
        if not todo:
            print('Everything is already patched.')
            return 0

        if not any(p[2] in text for p in PATCHES):
            # unpatched file (fresh install or just updated): keep it as the backup
            shutil.copyfile(asar, bak)
            print('Backed up original to app.asar.bak')

        for pid, desc, marker, apply in todo:
            new_text = apply(text)
            if len(new_text) != len(text) or marker not in new_text:
                raise PatchError('%s produced a bad result' % pid)
            text = new_text

        with open(asar, 'r+b') as f:
            f.write(text.encode('latin-1'))
        print('Done. Start RL Career Hub as normal.')
        return 0
    except PatchError as e:
        print('Patch failed, nothing was changed: %s' % e)
        return 1
    except PermissionError:
        print('app.asar is in use. Close RL Career Hub completely (check the system tray) and try again.')
        return 1


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
