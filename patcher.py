"""RL Career Hub community patcher.

Applies small in-place patches to resources/app.asar of an installed RL Career Hub.
Every patch keeps app.asar exactly the same size, so nothing else in the archive moves.
The unmodified file is kept as app.asar.bak; run with --restore to put it back.

Usage:  python patcher.py "<RL Career Hub install folder>" [--restore]
(patch.bat runs this with the Python that ships inside RL Career Hub, so nothing needs installing.)
"""
import hashlib
import json
import os
import re
import shutil
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))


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
        "&&DRILL_PAY[e.grade]).map(e=>e.grade).concat(s>=.75?'A':s>=.55?'B':s>=.35?'C':s>=.15?'D':'F').sort()[0],",
    )
    out = fit(fn, shrink_literals(out))
    return text[:start] + out + text[end:]


# --------------------------------------------------------------------------- asar archive

class Asar:
    """Minimal reader/writer for Electron's asar format.

    Changed and new files are appended after the original data; the original bytes are kept
    as they are, so every untouched file stays byte-identical.
    """
    BLOCK = 4 * 1024 * 1024

    def __init__(self, data):
        json_len = struct.unpack_from('<I', data, 12)[0]
        self.header = json.loads(data[16:16 + json_len].decode('utf-8'))
        self.base = 8 + struct.unpack_from('<I', data, 4)[0]
        self.body = data[self.base:]
        self.extra = []  # appended blobs
        self.extra_len = 0

    def _node(self, path, create=False):
        node = self.header
        parts = path.split('/')
        for i, part in enumerate(parts):
            files = node.setdefault('files', {}) if create else node.get('files', {})
            if part not in files:
                if not create:
                    raise PatchError('%s is not in app.asar' % path)
                files[part] = {} if i == len(parts) - 1 else {'files': {}}
            node = files[part]
        return node

    def read(self, path):
        node = self._node(path)
        if 'offset' not in node:  # appended earlier in this run
            return node['_data']
        start = int(node['offset'])
        return self.body[start:start + node['size']]

    def write(self, path, data):
        node = self._node(path, create=True)
        if node.get('unpacked'):
            raise PatchError('%s is stored outside app.asar' % path)
        node.pop('offset', None)
        node['_data'] = data
        node['size'] = len(data)
        node['integrity'] = {
            'algorithm': 'SHA256',
            'hash': hashlib.sha256(data).hexdigest(),
            'blockSize': self.BLOCK,
            'blocks': [hashlib.sha256(data[i:i + self.BLOCK]).hexdigest()
                       for i in range(0, max(len(data), 1), self.BLOCK)],
        }

    def fix_integrity(self):
        """Refresh checksums of files that in-place patches changed."""
        def walk(node, prefix):
            for name, child in node.get('files', {}).items():
                path = prefix + name
                if 'files' in child:
                    walk(child, path + '/')
                elif 'offset' in child and child.get('integrity'):
                    data = self.read(path)
                    if hashlib.sha256(data).hexdigest() != child['integrity']['hash']:
                        self.write(path, data)
        walk(self.header, '')

    def build(self):
        tail = []
        pos = len(self.body)

        def place(node):
            nonlocal pos
            for child in node.get('files', {}).values():
                if 'files' in child:
                    place(child)
                elif '_data' in child:
                    data = child.pop('_data')
                    child['offset'] = str(pos)
                    tail.append(data)
                    pos += len(data)
        place(self.header)

        js = json.dumps(self.header, separators=(',', ':'), ensure_ascii=False).encode('utf-8')
        padded = js + b'\0' * (-len(js) % 4)
        header_pickle = struct.pack('<II', 4 + len(padded), len(js)) + padded
        size_pickle = struct.pack('<II', 4, len(header_pickle))
        return b''.join([size_pickle, header_pickle, self.body] + tail)


COOP_MARKER = b'/*rlcareer-coop*/'


def is_patched(data):
    text = data.decode('latin-1')
    return (any(p[2] in text for p in PATCHES) or COOP_MARKER in data
            or AUTO_TRAIN_MARKER.encode() in data or LATE_BM_MARKER in data)


COOP_ENGINE_JS = r'''/*rlcareer-coop*/
let rlcCoopDailyHook=null,rlcCoopLineupHook=null,rlcCoopPromisedHook=null,rlcCoopSeriesHook=null,rlcCoopSeasonHook=null;
// Personal daily steps for a co-op player who isn't the one currently playing.
function rlcMemberDaily(s,rand){
  const steps=[()=>settleBets(s),()=>growMyPosts(s),()=>processNotice(s),()=>processDms(s),()=>processPlatformPay(s),
    ()=>recordAnalytics(s),()=>processCareerBids(s),()=>processCareerChat(s),()=>driftTrust(s),()=>payday(s),
    ()=>settleObjectives(s),()=>{if(typeof rlcAutoTrain==='function')rlcAutoTrain(s,rand);}];
  for(const f of steps){try{f();}catch(e){}}
}
// What a finished club series does to the (swapped-in) co-op player: the same personal steps the
// game takes for your own player after a simulated series.
function rlcMemberSeries(s,f,rand,homeLine,awayLine){
  if(!isPlayerCareer(s)||sideFixture(f)||s.freeAgency)return;
  const side=userSideId(s,f);
  if(side==null)return;
  const won=(side===f.homeId)===((f.homeWins||0)>(f.awayWins||0));
  const line=side===f.homeId?homeLine:awayLine;
  standingAfterSeries(s,f,won,line);
  if(line.includes(s.userPlayerId)){
    adjustUserStrength(s,won,0,rand);
    trustFromSeries(s,won,f.mvpId===s.userPlayerId);
    careerChatAfterSeries(s,f,won,line);
  }
  openUserPostPrompt(s,rand,f,{goals:0,assists:0,won,gained:0,played:false});
  settleObjectives(s);
}
// Season end for a co-op player who isn't the one starting the next season.
function rlcMemberSeasonEnd(s){
  if(!isPlayerCareer(s))return null;
  settleBets(s);settleObjectives(s);
  return buildSeasonReview(s);
}
function rlcMemberContract(s,p){standingContractEnds(s,p);}
function rlcMemberWages(s){wageReview(s);liftCareerWage(s);}
function rlcMemberNewSeason(s,review){
  if(review){
    s.seasonReview=review;
    pushInbox(s,{type:'review',title:tl('Season {season} review',{season:review.season}),
      body:review.verdict+'\n\n'+(review.objectives?tl('Objectives: {done} of {of}.',review.objectives)+' ':'')+tl('Rating: {from} to {to}.',review.rating),
      link:'objectives'});
    ensureObjectives(s);
  }
  standingNewSeason(s);
}
function rlcAvailable(s,id){const p=playerById(s,id);return !!p&&!p.retired&&isAvailable(s,p);}
// The game's own functions, wrapped (the originals are renamed rlc...0).
function userLineup(s){const r=rlcUserLineup0(s);return (rlcCoopPromisedHook&&rlcCoopPromisedHook(s,r))||r;}
// Only the host's actions move the calendar on to the next series.
function nextUserSeries(s,rand,id){if(s.coop&&s.coop.active!==s.coop.host)return null;return rlcNextUserSeries0(s,rand,id);}
function startNextSeason(s,rand){
  if(rlcCoopSeasonHook)rlcCoopSeasonHook(s,'before');
  const out=rlcStartNextSeason0(s,rand);
  if(rlcCoopSeasonHook)rlcCoopSeasonHook(s,'after');
  return out;
}
// A new co-op player's own career: the game's own start of a player career (startPlayerCareer).
function rlcInitMember(s,o){
  s.inbox=[];
  s.profile={avatar:null,banner:null,bio:null,reachSeen:false,siteDark:false,siteDarkOverride:null};
  startPlayerCareer(s,{playerRating:o&&o.rating});
  const w=s.inbox.find(m=>m.type==='welcome');
  if(w)w.body=welcomeBody(s,managerPick(s).includes(s.userPlayerId));
}
// A new co-op player on the current team, made the way a new player career makes your player.
function rlcCreatePlayer(s,o){
  const team=teamById(s,s.userTeamId);
  if(!team)throw new Error('team not found');
  const rand=makeRand((Date.now()^(s.players.length*7919))>>>0);
  let id=s.players.reduce((m,p)=>Math.max(m,p.id),-1)+1;
  if(Number(s.nextId)>id)id=Number(s.nextId);
  s.nextId=id+1;
  const pick={playerRating:o.rating};
  const strength=Math.round(teamStrength(s,autoLineup(s,team)))||60;
  const p=makePlayer(rand,new Set(s.players.map(x=>x.name)),{id,teamId:team.id,age:randInt(rand,16,18),
    rating:startRatingFor(pick,realism(s)?PROSPECT_RATING:clamp(strength-6,45,95)),isUser:true,name:o.name||'You',nation:o.nation||null});
  setChosenRating(p,pick);
  p.potential=p.rating;p.strengthProgress=0;
  s.players.push(p);team.playerIds.push(p.id);
  realiseNewPlayers(s);
  return p.id;
}
module.exports.rlcCreatePlayer=rlcCreatePlayer;
module.exports.rlcMemberDaily=rlcMemberDaily;
module.exports.rlcInitMember=rlcInitMember;
module.exports.rlcSetDailyHook=f=>{rlcCoopDailyHook=f;};
module.exports.rlcSetLineupHook=f=>{rlcCoopLineupHook=f;};
module.exports.rlcManagerPick=s=>managerPick(s);
module.exports.rlcAvailable=rlcAvailable;
module.exports.rlcMemberSeries=rlcMemberSeries;
module.exports.rlcMemberSeasonEnd=rlcMemberSeasonEnd;
module.exports.rlcMemberContract=rlcMemberContract;
module.exports.rlcMemberWages=rlcMemberWages;
module.exports.rlcMemberNewSeason=rlcMemberNewSeason;
module.exports.rlcSetPromisedHook=f=>{rlcCoopPromisedHook=f;};
module.exports.rlcSetSeriesHook=f=>{rlcCoopSeriesHook=f;};
module.exports.rlcSetSeasonHook=f=>{rlcCoopSeasonHook=f;};
'''


def _function_body(js, name):
    """(start, end, parameter names) of the one function called `name` (up to the next function)."""
    found = list(re.finditer(r'function %s\(([\w,]*)\)\{' % name, js))
    if len(found) != 1:
        raise PatchError('%s() has changed; co-op cannot be added' % name)
    end = js.find('function ', found[0].end())
    while end >= 0 and not re.match(r'function [A-Za-z]\w*\(', js[end:end + 80]):
        end = js.find('function ', end + 9)
    return found[0].start(), end if end >= 0 else len(js), found[0].group(1).split(',')


def _insert(js, name, pattern, make):
    """Inside function `name`, replace the single match of `pattern` with make(match, params)."""
    start, end, params = _function_body(js, name)
    found = list(re.compile(pattern(params)).finditer(js, start, end))
    if len(found) != 1:
        raise PatchError('%s() has changed; co-op cannot be added' % name)
    m = found[0]
    return js[:m.start()] + make(m, params) + js[m.end():]


def hook_matches_and_seasons(js):
    """Co-op players other than the active one also get the personal effects of matches and
    season ends."""
    js = _insert(js, 'finishSimulatedSeries',
                 lambda p: r'socialAfterMatch\(%s,%s,%s\);' % (p[0], p[6], p[1]),
                 lambda m, p: m.group(0) + 'if(rlcCoopSeriesHook)rlcCoopSeriesHook(%s,%s,%s,%s,%s);'
                 % (p[0], p[1], p[6], p[4], p[5]))
    js = _insert(js, 'seriesAfterGame',
                 lambda p: r'socialAfterMatch\(%s,%s,%s\);' % (p[0], p[7], p[1]),
                 lambda m, p: m.group(0) + 'if(rlcCoopSeriesHook)rlcCoopSeriesHook(%s,%s,%s,%s?%s:%s,%s?%s:%s);'
                 % (p[0], p[1], p[7], p[5], p[2], p[3], p[5], p[3], p[2]))
    # an expiring contract: a co-op player's club decides it the way it does for yours
    js = _insert(js, 'startNextSeason',
                 lambda p: r'standingContractEnds\(%s,(\w+)\);else (\1(?:\[[^\]]*\]|\.contractSeasons))=(0x1|1);' % p[0],
                 lambda m, p: "standingContractEnds(%s,%s);else if(!(rlcCoopSeasonHook&&rlcCoopSeasonHook(%s,'contract',%s)))%s=%s;"
                 % (p[0], m.group(1), p[0], m.group(1), m.group(2), m.group(3)))
    js = _insert(js, 'startNextSeason',
                 lambda p: r'liftCareerWage\(%s\),' % p[0],
                 lambda m, p: m.group(0) + "rlcCoopSeasonHook&&rlcCoopSeasonHook(%s,'wages')," % p[0])
    for name, new in (('userLineup', 'rlcUserLineup0'), ('nextUserSeries', 'rlcNextUserSeries0'),
                      ('startNextSeason', 'rlcStartNextSeason0')):
        start, _, _ = _function_body(js, name)
        js = js[:start] + 'function ' + new + js[start + len('function ' + name):]
    return js


def add_coop(archive):
    """Add the co-op module (coop/ in this repo) and hook it into the app."""
    src = os.path.join(HERE, 'coop')
    for name in sorted(os.listdir(src)):
        full = os.path.join(src, name)
        if os.path.isfile(full):
            with open(full, 'rb') as f:
                # UI files sit next to the app's own renderer files (same origin for its CSP)
                dest = 'renderer/' + name if name.startswith('coop-ui') else 'coop/' + name
                archive.write(dest, f.read())

    # engine: per-player daily steps for co-op teammates, and setting up a new teammate's career
    js = archive.read('engine/league.js').decode('utf-8')
    start = js.find('function processDailyEvents(')
    m = re.compile(r"function processDailyEvents\((\w+),(\w+)\)").match(js, start)
    end = js.find('settleObjectives(%s);}' % m.group(1), start) if m else -1
    if start < 0 or js.count('function processDailyEvents(') != 1 or not m or end < 0:
        raise PatchError('processDailyEvents() has changed; co-op cannot be added')
    end += len('settleObjectives(%s);' % m.group(1))
    js = js[:end] + 'if(rlcCoopDailyHook)rlcCoopDailyHook(%s,%s);' % (m.group(1), m.group(2)) + js[end:]
    # a rival team with a co-op player on it picks its lineup through co-op (that player's career)
    start = js.find('function lineupFor(')
    lf = re.compile(r"return (\w+)\['id'\]===(\w+)\['userTeamId'\]\?userLineup\(\2\):autoLineup\(\2,\1\);\}").search(js, start) if start >= 0 else None
    if not lf or lf.start() - start > 800:
        raise PatchError('lineupFor() has changed; co-op cannot be added')
    team, st = lf.group(1), lf.group(2)
    js = (js[:lf.start()] + "if(rlcCoopLineupHook&&%s['id']!==%s['userTeamId']){const rlcL=rlcCoopLineupHook(%s,%s);if(rlcL&&rlcL.length)return rlcL;}" % (team, st, st, team)
          + js[lf.start():])
    js = hook_matches_and_seasons(js)
    js += '\n;' + COOP_ENGINE_JS
    archive.write('engine/league.js', js.encode('utf-8'))

    # main process: a hook at the very top (before the app registers its requests) and one at the
    # end, which runs inside main.js so it can reach the career (state, engine, win...)
    main = archive.read('main.js')
    strict = b"'use strict';"
    if not main.startswith(strict):
        raise PatchError('main.js has changed; co-op cannot be added')
    main = (strict + COOP_MARKER + b'require("./coop/main.js").early(require("electron").ipcMain);'
            + main[len(strict):])
    # a friend's drill runs on their own PC with a copy of their career: the result goes to the
    # host (rlcCoopSession) and the copy is never saved on the friend's PC (rlcCoopNoSave)
    m = re.search(rb"'onSession':(\w+)=>\{if\(!state\)return null;", main)
    s = re.search(rb"function saveState\(\)\{(?:const \w+=\w+;)?if\(!state\)return;", main)
    if not m or not s or len(re.findall(rb"function saveState\(\)\{", main)) != 1:
        raise PatchError('main.js drills/saving have changed; co-op cannot be added')
    main = main[:m.end()] + b'if(global.rlcCoopSession)return global.rlcCoopSession(' + m.group(1) + b');' + main[m.end():]
    s = re.search(rb"function saveState\(\)\{(?:const \w+=\w+;)?if\(!state\)return;", main)
    main = main[:s.end()] + b'if(global.rlcCoopNoSave)return;' + main[s.end():]
    main += (b'\n;' + COOP_MARKER + b'try{require("./coop/main.js")({app,ipcMain,engine,'
             b'getState:()=>state,setState:v=>{state=v},saveState:()=>saveState(),snapshot:()=>snapshot(),'
             b'getWin:()=>win,getSave:()=>({id:saveId,name:saveName}),'
             b'copySave:n=>{saveId=makeSaveId(n);saveName=n;saveState();return saveId}})}'
             b'catch(e){console.error("[coop] failed to start",e)}\n')
    archive.write('main.js', main)

    # preload: a small bridge for the co-op UI
    preload = archive.read('preload.js')
    preload += (b'\n;' + COOP_MARKER + b'require("electron").contextBridge.exposeInMainWorld("rlcCoop",'
                b'{call:(n,a)=>require("electron").ipcRenderer.invoke("coop:"+n,a),'
                b'on:f=>require("electron").ipcRenderer.on("coop:event",(e,d)=>f(d))});\n')
    archive.write('preload.js', preload)

    # renderer: load the co-op UI after the app
    html = archive.read('renderer/index.html')
    anchor = b'<script src="version-label.js"></script>'
    if html.count(anchor) != 1:
        raise PatchError('renderer/index.html has changed; co-op UI cannot be added')
    html = html.replace(anchor, anchor + b'\n  <link rel="stylesheet" href="coop-ui.css" />'
                                         b'\n  <script src="coop-ui.js"></script>')
    archive.write('renderer/index.html', html)


AUTO_TRAIN_MARKER = '/*rlcareer-auto-train*/'
AUTO_TRAIN_JS = AUTO_TRAIN_MARKER + r'''
function rlcAutoTrain(s,rand){try{
  if(!s||s.rlcAutoTrain===false)return;
  if(!isPlayerCareer(s)){
    // manager career: run squad training as soon as it is off cooldown (uses the slots you set)
    if(trainingReady(s))runTraining(s,rand);
    return;
  }
  // player career: on the last day of the week, simulate the drill if you haven't done one
  const w=drillWeek(s);
  if(w.done||w.daysLeft>1)return;
  const owned=drillsOwned(s);
  if(!owned.length)return;
  // Re-checked every week over every map of every drill you own (so newly bought drills count):
  // simulating gives the better of your best played grade on that map (with sim-best-grade) and the
  // game's roll, which is fixed for the week, so work out exactly what each map gives. Pick the most XP.
  // (XP depends on grade, drill type and map difficulty.)
  const rank={A:0,B:1,C:2,D:3,F:4};
  const played={};
  for(const e of s.drillLog||[]){
    if(!e||e.simulated||!(e.grade in rank))continue;
    if(!played[e.map]||rank[e.grade]<rank[played[e.map]])played[e.map]=e.grade;
  }
  const me=playerById(s,s.userPlayerId);
  const toGrade=v=>v>=.75?'A':v>=.55?'B':v>=.35?'C':v>=.15?'D':'F';
  const simXp=(kind,m)=>{ // exactly the roll simulateDrill makes (seeded by week, map and player)
    const base=((me?me.rating:60)-55)/40-(SIM_DIFF[m.difficulty]||0)+SIM_LIFT;
    const r=makeRand(nameSeed('drill-sim:'+w.key+':'+m.id+':'+s.userPlayerId+(s.drillTest?':'+((s.simRolls||0)+1):'')));
    const roll=toGrade(base+(r()+r()+r()-1.5)*.2);
    return drillXp(played[m.id]&&rank[played[m.id]]<rank[roll]?played[m.id]:roll,kind,m);
  };
  let pick=null;
  for(const kind of owned)for(const m of mapsFor(kind)){
    const xp=simXp(kind,m);
    if(!pick||xp>pick.xp||(xp===pick.xp&&played[m.id]&&!pick.played))pick={kind,map:m.id,xp,played:!!played[m.id]};
  }
  const last=(s.drillLog||[]).slice().reverse().find(e=>e&&owned.includes(e.kind));
  if(pick)simulateDrill(s,pick.kind,pick.map);
  else simulateDrill(s,last?last.kind:owned[0],null);
}catch(e){}}
'''


def add_auto_train(archive):
    """Training runs by itself as days pass (drills in a player career, squad training as a manager)."""
    js = archive.read('engine/league.js').decode('utf-8')
    m = re.search(r"function processDailyEvents\((\w+),(\w+)\)\{const \w+=\w+;"
                  r"if\(\1\['lastProcessedDate'\]===\1\[\w+\(0x\w+\)\]\)return;", js)
    if not m or js.count('function processDailyEvents(') != 1:
        raise PatchError('processDailyEvents() has changed; auto training cannot be added')
    js = js[:m.end()] + 'rlcAutoTrain(%s,%s);' % (m.group(1), m.group(2)) + js[m.end():]
    js += '\n;' + AUTO_TRAIN_JS
    archive.write('engine/league.js', js.encode('utf-8'))


LATE_BM_MARKER = b'/*rlcareer-late-bakkesmod*/'
LATE_BM_WAIT_MS = 20000  # after the game's process is up: by then it has reached its main menu


def add_late_bakkesmod(archive):
    """Steam matches: start BakkesMod once Rocket League has loaded, as the app already does for
    Epic, instead of before the game starts."""
    main = archive.read('main.js')
    head = list(re.finditer(rb"async function openGameInMenu\((\w+),\{beforeOwnCopy:\w+,steam:steam=!\[\]\}=\{\}\)\{", main))
    start = list(re.finditer(rb"if\(!steam\)\{(?=console)", main))
    if len(head) != 1 or len(start) != 1 or start[0].start() < head[0].end() \
            or b"function bakkesProcess(" not in main:
        raise PatchError('the way matches are launched has changed; late BakkesMod cannot be added')
    current = head[0].group(1)
    # before the game starts: close BakkesMod so it cannot hook the game while it loads
    close = LATE_BM_MARKER + b"if(steam){try{await bakkesProcess('').stop();}catch(e){}}"
    # once the game is up: give it time to finish loading, then start BakkesMod
    later = (b"if(steam){console.log('[career tracking] Waiting for Rocket League to load before starting BakkesMod');"
             b"await sleep(%d);if(!%s())return null;}{" % (LATE_BM_WAIT_MS, current))
    main = (main[:head[0].end()] + close + main[head[0].end():start[0].start()] + later + main[start[0].end():])
    archive.write('main.js', main)


FILE_PATCHES = [
    ('auto-train', 'Training happens automatically (weekly drill / squad training)', add_auto_train),
    ('coop', 'Online co-op career (login, shared career, Teammates tab)', add_coop),
    ('late-bakkesmod', 'Steam matches: BakkesMod starts after Rocket League has loaded', add_late_bakkesmod),
]


PATCHES = [
    ('sim-best-grade',
     'Simulating a drill gives at least your best grade from played runs on that drill map',
     '.simulated&&DRILL_PAY[e.grade]',
     patch_sim_best_grade),
]


# --------------------------------------------------------------------------- picking patches

MENU = [  # (id, what it does) in the order shown
    ('coop', 'Online co-op career with friends over Hamachi (Setup screen + CO-OP tab)'),
    ('auto-train', 'Training runs by itself: your weekly drill is simulated on Sunday for the most XP'),
    ('sim-best-grade', 'Simulated drills never grade worse than your best played grade on that map'),
    ('late-bakkesmod', 'Steam: start BakkesMod after the game loads (try if Rocket League crashes starting)'),
]
CHOICES_FILE = os.path.join(HERE, 'patch-choices.json')


def choose():
    """Let the player switch patches on/off (all off at first; remembered in patch-choices.json)."""
    try:
        with open(CHOICES_FILE) as f:
            on = set(json.load(f)) & set(m[0] for m in MENU)
    except (OSError, ValueError):
        on = set()
    while True:
        print()
        print('  Pick your patches (type a number to switch it on/off, then press Enter on an empty line):')
        print()
        for i, (pid, text) in enumerate(MENU, 1):
            print('   %d. [%s] %s' % (i, 'X' if pid in on else ' ', text))
        print()
        try:
            answer = input('  Number to switch, or Enter to install: ').strip()
        except EOFError:
            answer = ''
        if not answer:
            break
        if answer.isdigit() and 1 <= int(answer) <= len(MENU):
            pid = MENU[int(answer) - 1][0]
            on.symmetric_difference_update({pid})
        else:
            print('  Type a number from 1 to %d.' % len(MENU))
    try:
        with open(CHOICES_FILE, 'w') as f:
            json.dump(sorted(on), f)
    except OSError:
        pass
    print()
    return on


# --------------------------------------------------------------------------- main

def main(argv):
    args = [a for a in argv if not a.startswith('--')]
    restore = '--restore' in argv
    # --only=coop,auto-train  applies just those patches (default: all)
    only = None
    for a in argv:
        if a.startswith('--only='):
            only = set(x.strip() for x in a[len('--only='):].split(',') if x.strip())
    known = set(p[0] for p in PATCHES) | set(p[0] for p in FILE_PATCHES)
    if only is not None and not only <= known:
        print('Unknown patch name(s): %s. Known: %s' % (', '.join(sorted(only - known)), ', '.join(sorted(known))))
        return 2
    if '--choose' in argv and not restore:
        only = choose()
        if only is None:
            return 1
    wanted = lambda pid: only is None or pid in only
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

        if only is not None and not only:
            if os.path.isfile(bak):
                shutil.copyfile(bak, asar)
            print('No patches picked: RL Career Hub is back to normal.')
            return 0

        with open(asar, 'rb') as f:
            data = f.read()

        # Always rebuild from the untouched original, so re-running picks up new patch versions.
        if is_patched(data):
            if not os.path.isfile(bak):
                raise PatchError('app.asar is patched but app.asar.bak is missing; reinstall RL Career Hub')
            with open(bak, 'rb') as f:
                data = f.read()
            if is_patched(data):
                raise PatchError('app.asar.bak is not an original file; reinstall RL Career Hub')
        else:
            # fresh install or just updated: this is the new original
            shutil.copyfile(asar, bak)
            print('Backed up original to app.asar.bak')

        text = data.decode('latin-1')  # byte-for-byte round trip
        for pid, desc, marker, apply in PATCHES:
            if not wanted(pid):
                continue
            print('  applying %s: %s' % (pid, desc))
            new_text = apply(text)
            if len(new_text) != len(text) or marker not in new_text:
                raise PatchError('%s produced a bad result' % pid)
            text = new_text
        data = text.encode('latin-1')

        archive = Asar(data)
        archive.fix_integrity()
        applied = [p[0] for p in PATCHES + [(f[0], 0, 0, 0) for f in FILE_PATCHES] if wanted(p[0])]
        for pid, desc, apply in FILE_PATCHES:
            if not wanted(pid):
                continue
            print('  applying %s: %s' % (pid, desc))
            apply(archive)
        if wanted('coop'):  # lets co-op tell the host which patches this install has
            archive.write('coop/features.json', json.dumps(applied).encode('utf-8'))
        data = archive.build()

        tmp = asar + '.tmp'
        with open(tmp, 'wb') as f:
            f.write(data)
        os.replace(tmp, asar)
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
