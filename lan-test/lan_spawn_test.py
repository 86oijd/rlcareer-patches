"""LAN co-op test: add RL Career Hub's bots to a LAN match that is already running.

Run by lan-test.bat with the Python bundled in RL Career Hub:
    python lan_spawn_test.py <install folder> launch
    python lan_spawn_test.py <install folder> spawn  --humans N [--list-humans]
    python lan_spawn_test.py <install folder> status

launch  Starts Rocket League in RLBot mode (anti-cheat off) in free play, so the host
        can go to the main menu and use Create LAN Match.
spawn   Takes the cars from your last career match (rlbot_match.json), keeps the bots,
        drops blue bots so N humans + bots = 3 on blue, and spawns them into the
        current match WITHOUT restarting it (RLBot's ContinueAndSpawn).
        --list-humans also puts N human entries in the config (variant B).
status  Prints who RLBot sees in the current match.

Everything printed is also written to lan-test-log.txt next to this script.
"""
import json
import os
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
LOG = HERE / 'lan-test-log.txt'


def log(*parts):
    line = ' '.join(str(p) for p in parts)
    print(line, flush=True)
    with open(LOG, 'a', encoding='utf-8') as f:
        f.write(line + '\n')


def main(argv):
    if len(argv) < 2 or argv[1] not in ('launch', 'spawn', 'status'):
        print(__doc__)
        return 2
    install = Path(argv[0].strip().strip('"'))
    mode = argv[1]
    humans = 1
    if '--humans' in argv:
        humans = max(1, min(3, int(argv[argv.index('--humans') + 1])))
    list_humans = '--list-humans' in argv

    rlbot_dir = install / 'resources' / 'rlbot'
    server = rlbot_dir / 'core' / 'RLBotServer.exe'
    if not server.is_file():
        log('Could not find', server)
        return 1
    sys.path.insert(0, str(rlbot_dir))  # the app's own start_match.py helpers
    import rlbot.flat as flat
    from rlbot.config import get_human, load_player_config, load_psyonix_config
    from rlbot.managers import MatchManager
    import start_match as sm

    spec_path = Path(os.environ['APPDATA']) / 'rl-career-hub' / 'rlbot_match.json'
    spec = json.loads(spec_path.read_text(encoding='utf-8')) if spec_path.is_file() else {}

    log('=' * 60)
    log(time.strftime('%Y-%m-%d %H:%M:%S'), 'mode:', mode, 'humans:', humans,
        'list-humans:', list_humans)

    players = []
    if mode == 'launch':
        players.append(get_human(0))
    elif mode == 'spawn':
        cars = [c for c in spec.get('cars', []) if str(c.get('type')).lower() != 'human']
        if not cars:
            log('No career match found in', spec_path, '- using Psyonix bots instead.')
            cars = [{'type': 'psyonix', 'team': 0, 'name': 'Blue Bot %d' % i} for i in range(2)] + \
                   [{'type': 'psyonix', 'team': 1, 'name': 'Orange Bot %d' % i} for i in range(3)]
        blue_bots = [c for c in cars if int(c.get('team', 0)) == 0][:max(0, 3 - humans)]
        orange_bots = [c for c in cars if int(c.get('team', 0)) == 1]
        if list_humans:
            players += [get_human(0) for _ in range(humans)]
        for car in blue_bots + orange_bots:
            team = int(car.get('team', 0))
            if str(car.get('type')).lower() == 'psyonix':
                players.append(load_psyonix_config(team, flat.PsyonixSkill.Pro, car.get('name')))
            else:
                cfg = load_player_config(car['botToml'], team, car.get('name') or None)
                sm.apply_livery(cfg, car.get('livery'))
                players.append(cfg)
            log('  config: team', team, car.get('type'), car.get('name'))

    port = sm.start_server_ourselves(server)
    mm = MatchManager(server)
    mm.rlbot_server_port = port
    try:
        mm.connect(wants_match_communications=False, wants_ball_predictions=False,
                   close_between_matches=False)
        if mode != 'status':
            config = flat.MatchConfiguration(
                launcher=sm.enum_by_name(flat.Launcher, spec.get('launcher', 'Steam'), flat.Launcher.Steam),
                auto_start_agents=True,
                wait_for_agents=True,
                game_map_upk=spec.get('map', 'Stadium_P'),
                player_configurations=players,
                game_mode=flat.GameMode.Soccar,
                freeplay=(mode == 'launch'),
                mutators=flat.MutatorSettings(),
                existing_match_behavior=(flat.ExistingMatchBehavior.Restart if mode == 'launch'
                                         else flat.ExistingMatchBehavior.ContinueAndSpawn),
                enable_state_setting=True,
                performance_monitor=flat.PerformanceMonitor.NeverShow,
            )
            log('starting' if mode == 'launch' else 'spawning into current match', '...')
            mm.start_match(config, wait_for_start=False, ensure_server_started=False)
            if mode == 'launch':
                sm.wait_for_match(mm)
                log('Rocket League is up in RLBot mode. Leave free play and use Create LAN Match.')
                return 0

        # report what RLBot can see for ~10 seconds
        relay = mm.rlbot_interface
        deadline = time.monotonic() + 10
        while time.monotonic() < deadline:
            relay.handle_incoming_messages(blocking=False)
            time.sleep(0.05)
        packet = mm.packet
        if packet is None:
            log('RLBot received no game data - is Rocket League running in RLBot mode?')
            return 1
        log('match phase:', str(packet.match_info.match_phase).split('.')[-1])
        for p in packet.players:
            log('  car: team', p.team, 'bot' if p.is_bot else 'HUMAN', repr(p.name))
        log('Now check on EVERY PC: do the bots appear, move, and play normally?')
        return 0
    finally:
        try:
            mm.disconnect()
        except OSError:
            pass


if __name__ == '__main__':
    try:
        sys.exit(main(sys.argv[1:]))
    except Exception as e:  # keep the error in the log for reporting back
        import traceback
        log('ERROR:', repr(e))
        log(traceback.format_exc())
        sys.exit(1)
