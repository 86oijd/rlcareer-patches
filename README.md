# RL Career Hub community patches

Small unofficial tweaks for an installed copy of RL Career Hub. Pick the ones you want: they are all off until you switch them on. Not made by or affiliated with the RL Career Hub developer.

This repo contains **only patch scripts**, no part of the app. Everyone needs their own copy of RL Career Hub installed.

## Patches

| Patch | What it does |
|---|---|
| `sim-best-grade` | Simulating a drill never gives worse than the best grade you've earned by actually playing that drill map (an A before = an A when simulated). It gives whichever is better: that grade or the normal roll, so a bad run never holds you back. Simulated results don't count towards your best. |
| `coop` | Online co-op career for up to 3 players over Hamachi. Adds the CO-OP tab. See below. |
| `late-bakkesmod` | **Experimental, Steam only.** For match launches, BakkesMod starts about 20 seconds after Rocket League opens (once it has loaded) instead of before the game starts, the way the app already does it for Epic. Try it if Rocket League sometimes crashes while starting a match. Each launch takes a little longer. Drills are unchanged. |
| `auto-train` | Training happens by itself as days pass. **Player career:** if you haven't done your weekly drill by Sunday, it's simulated for you on the map that pays the most XP that week. It re-checks every map of every drill you own each week, so newly bought drills count: it works out exactly what grade simulating each map gives that week (the better of your best played grade and the game's roll). You can still play a drill yourself any day before that. **Manager career:** squad training runs as soon as it's off cooldown, using the players in your training slots. |

## Online co-op career

Up to 3 people share one player career. Each of you plays your own player, on the same team or on rival teams in the same region. The league, matches and the social feed are shared. Your wallet, wages, contract, agent, drills, inbox, bets and social follows are your own.

The career lives on the **host's PC**. Friends connect to it over **Hamachi**. You don't need port forwarding or any online account.

**Everyone:** run `patch.bat` with **co-op** switched on (see below), and be in the same Hamachi network. You can leave the other patches off. In a co-op career, the host's patches decide how drills work for everyone.

**Host:**
1. Load your player career and open the **SETUP** tab. The **Online co-op** section is at the top.
2. Under *Host this career*, choose a username and password for yourself and click **Host**. This makes a separate co-op copy of your career called "*name* (co-op)" and switches to it. Your solo save stays exactly as it was, so you can still play it alone.
3. The tab shows your Hamachi address (starts with `25.`). Send it to your friends.
4. The first time, Windows may ask whether RL Career Hub can use the network. Allow it.
5. Keep RL Career Hub open while your friends play.

**Friends:**
1. Open RL Career Hub and go to **Setup & community bots** (or the **SETUP** tab inside a career). The **Online co-op** section is at the top.
2. Under *Join a friend*, enter the host's address, pick a username and password, and click **Join**.
3. The first time, you make your player on the game's own new-career screens, exactly like starting a player career: pick a club in the host's league (their team or a rival in their region), then your name, country and starting rating, and Start the career. You start like any new player (on the bench, trust 35, $0). After that, the same username and password always get you back in.

**Good to know:**
- Each day that passes pays everyone's wages and runs everyone's weekly drill (with `auto-train`), not just the person who clicked.
- Anyone can press Advance, but the days stop at the host's matches until the host plays or simulates them. A friend on a rival team has their matches simulated when the day passes (or can simulate them first from their own screen). Matches involving the host's team are the host's to play or simulate.
- Matches and season ends count for everyone: manager's trust, standing, rating progress, season review, contract decision and new objectives.
- Friends play their drills in Rocket League on their own PC; the result goes into the shared career. Playing matches in Rocket League is host-only for now (friends can simulate theirs). Playing matches together over LAN comes next.
- The **CO-OP** tab (after Setup) shows every player's rating, money, wage, trust, contract, drills and season stats.
- Your username and password only work for that host's career.

## LAN co-op test

Want to try playing career matches together? Follow the step-by-step tutorial in [lan-test/README.md](lan-test/README.md). It covers the host and friends, Hamachi setup, and what to report back.

## How to use

1. Close RL Career Hub completely (check the system tray).
2. Double-click `patch.bat`. If the app isn't in the default location, it asks once for the install folder (the one containing `RL Career Hub.exe`) and remembers it in `install-folder.txt`. You can also drag that folder onto `patch.bat`.
3. Pick your patches: type a patch's number to switch it on or off, then press Enter on an empty line to install. Everything starts off. Your picks are remembered for next time (`patch-choices.json`). Picking nothing puts RL Career Hub back to normal.
4. Start RL Career Hub as normal.

Nothing needs installing: the script uses the Python that comes with RL Career Hub.

**After every RL Career Hub update, run `patch.bat` again.** Updates replace the patched file.

### Undo

Run from a terminal: `patch.bat "<install folder>" --restore`. This puts back the original file saved as `resources\app.asar.bak`.

## Notes

- Patches are tied to the app version they were written for. If an update changes that code, the patcher says so and changes nothing.
- The patcher always rebuilds from the untouched original (`app.asar.bak`), keeps every file it doesn't change byte-identical, and checks everything before writing.
- Everyone in a co-op career needs the same version of these patches. Download the latest and run `patch.bat` again whenever it changes.
