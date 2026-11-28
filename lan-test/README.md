# LAN co-op test

Checks whether RL Career Hub's bots can be added to a Rocket League **LAN match** that friends have joined from their own PCs. If they can, real online co-op career matches are possible.

## Before you start (everyone)

1. **Same virtual network:** all of you install **Radmin VPN** (or ZeroTier). The host creates a network with a name and password, and everyone else joins it. No port forwarding needed.
2. **Rocket League without anti-cheat:** LAN is only available when the game runs with anti-cheat off. Friends with RL Career Hub installed can start any drill or match from it, then quit to the main menu. Their game is then in the right mode.
3. **The host has played at least one career match**, so the test can reuse that match's real bots and kits. Without one, it uses standard Psyonix bots.

## Running the test (host only)

1. Double-click `lan-test.bat` and choose **1**. Rocket League opens in free play.
2. Leave free play and go to **Play - Private Match - Create LAN Match**. Set the teams so all of you are on **Blue**.
3. Friends go to **Join LAN Match** and join.
4. Start the match. Once you're all in, choose **2** in the menu (variant A) and enter how many of you are on Blue.
5. On **every** PC, check: do the bots appear? Do they drive and play properly? Is anything frozen, flickering or teleporting?
6. If anything was off, quit, start a new LAN match and try **3** (variant B).

Option **4** shows who RLBot can see in the match at any time.

## Reporting back

Everything is written to `lan-test-log.txt` in this folder. Send that file, plus what each person saw on their screen.
