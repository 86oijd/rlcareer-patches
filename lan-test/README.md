# LAN co-op test: full tutorial

This test checks whether RL Career Hub's bots can play in a Rocket League **LAN match** with friends joining from their own PCs. If it works, proper online co-op career matches can be built on it.

- **Host:** the person whose career bots get used. Runs the match.
- **Friend:** everyone else (up to 2). Joins the host's match.

Allow about 30 minutes the first time, mostly installing things.

---

## Part 1: Everyone (host and friends)

### 1. RL Career Hub installed and working
Each of you needs RL Career Hub installed with its setup finished (Rocket League found, BakkesMod set up), and **at least one match or drill played from the app**. That proves your install works, and the test uses it to start Rocket League the right way.

### 2. Download this test
1. Go to https://github.com/86oijd/rlcareer-patches
2. Click the green **Code** button, then **Download ZIP**.
3. Unzip it anywhere, for example your Desktop. The test is in the `lan-test` folder.

### 3. Hamachi (the virtual network)
1. Install **LogMeIn Hamachi** from vpn.net and sign in. It needs a free LogMeIn account.
2. Click the **power button** in Hamachi so it turns on.
3. **Host:** go to **Network - Create a new network**. Pick a network name and password and send both to your friends.
   **Friends:** go to **Network - Join an existing network** and enter the name and password.
4. If Windows asks whether the Hamachi network is public or private, choose **Private**.
5. Check that everyone shows a **green dot** in Hamachi. A yellow or red dot means you're not properly connected yet. See Troubleshooting below.

### 4. Close Rocket League and RL Career Hub
Start the test with both closed, on every PC.

---

## Part 2: Friends

1. Open the `lan-test` folder and double-click **`lan-test.bat`**.
   - If it asks for the install folder, paste the folder that contains `RL Career Hub.exe`.
2. Type **1** and press Enter. Rocket League opens in free play. It's now running with anti-cheat off, which LAN needs.
   - If Windows Firewall asks about Rocket League, tick **Private networks** and click **Allow**.
3. Leave the menu window open. In Rocket League, press **Esc** and **leave free play** to the main menu.
4. Go to **Play - Private Match - Join LAN Match**.
5. Wait for the host to say their match is up, then pick it from the list and join.
6. In the lobby, join **Blue**.
7. That's it. The host does the rest. Watch what happens to the bots, then fill in the checklist in Part 4.

---

## Part 3: Host

1. Open the `lan-test` folder and double-click **`lan-test.bat`**.
2. Type **1** and press Enter. Rocket League opens in free play.
   - If Windows Firewall asks about Rocket League, tick **Private networks** and click **Allow**.
3. Leave the menu window open. In Rocket League, press **Esc** and **leave free play** to the main menu.
4. Go to **Play - Private Match - Create LAN Match**.
   - Mode: **Soccar**, team size **3v3**. Any arena.
5. In the lobby, join **Blue**. Tell your friends the match is up.
6. Wait until **everyone is in the arena** on Blue.
7. Go back to the `lan-test.bat` window. Type **2** and press Enter.
   - When asked "How many humans are on BLUE", type how many of you are in the match (2 if it's you and one friend), and press Enter.
8. The bots should drop in within a few seconds: teammates to fill Blue up to 3, and a full Orange team from your last career match.
9. The window then lists every car RLBot can see. Play a minute or two and fill in the checklist in Part 4.

### If variant A goes wrong
Quit the match. Everyone goes back to the main menu. The host creates a **new** LAN match, everyone joins again, and this time the host types **3** instead of 2 (variant B).

### Option 4: "Show who RLBot sees"
You can use this at any point. It lists every car in the match and whether it's a bot or a human. Handy if something looks odd.

---

## Part 4: What to report back

**Everyone** answers on their own PC:
- Did the bots appear at all?
- Did they drive and play properly (chase the ball, hit it, go for saves)?
- Did anything look wrong: frozen bots, teleporting or stuttering, cars invisible, the match restarting or kicking anyone?
- How did your own car feel? Any lag?

**The host** also sends the file `lan-test\lan-test-log.txt`, and says which variant was used (2 or 3).

---

## Troubleshooting

| Problem | Try this |
|---|---|
| Hamachi shows a yellow dot or triangle | Turn Hamachi off and on again (power button). Make sure both people allowed Hamachi through Windows Firewall. Reboot if needed. |
| Friend can't see the match in Join LAN Match | Check the green dots in Hamachi. Make sure Rocket League was allowed on **Private** networks and Hamachi is set to **Private**. Close Rocket League completely and start again with option 1. |
| Private Match / LAN buttons say "Unavailable" | Rocket League wasn't started through option 1. Close it fully and use option 1. |
| The menu window says it couldn't find RL Career Hub | Paste the folder that contains `RL Career Hub.exe` when asked. |
| Option 2 or 3 shows an ERROR | Send the host's `lan-test-log.txt`. The error is saved in it. |
| Option 2 restarted the match or kicked a friend | Note that in the report, then try variant B (option 3) in a new LAN match. |
