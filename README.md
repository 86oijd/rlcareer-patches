# RL Career Hub community patches

Small unofficial tweaks for an installed copy of RL Career Hub. Not made by or affiliated with the RL Career Hub developer.

This repo contains **only patch scripts**, no part of the app. Everyone needs their own copy of RL Career Hub installed.

## Patches

| Patch | What it does |
|---|---|
| `sim-best-grade` | Simulating a drill gives you the best grade you've earned by actually playing that drill map (an A before = an A when simulated). If you've never played that map, the normal random roll is used. Simulated results don't count towards your best. |
| `auto-train` | Training happens by itself as days pass. **Player career:** if you haven't done your weekly drill by Sunday, it's simulated for you on the drill map where you've earned your best grade (so with `sim-best-grade` you keep getting that grade). You can still play a drill yourself any day before that. **Manager career:** squad training runs as soon as it's off cooldown, using the players in your training slots. |

## LAN co-op test

Want to try playing career matches together? Follow the step-by-step tutorial in [lan-test/README.md](lan-test/README.md). It covers the host and friends, Hamachi setup, and what to report back.

## How to use

1. Close RL Career Hub completely (check the system tray).
2. Double-click `patch.bat`. If the app isn't in the default location, it asks for the install folder (the one containing `RL Career Hub.exe`). You can also drag that folder onto `patch.bat`.
3. Start RL Career Hub as normal.

Nothing needs installing: the script uses the Python that comes with RL Career Hub.

**After every RL Career Hub update, run `patch.bat` again.** Updates replace the patched file.

### Undo

Run from a terminal: `patch.bat "<install folder>" --restore`. This puts back the original file saved as `resources\app.asar.bak`.

## Notes

- Patches are tied to the app version they were written for. If an update changes that code, the patcher says so and changes nothing.
- Every patch keeps `app.asar` exactly the same size and is checked before anything is written.
