# Speed test validation lab (local only)

* `sp_server.py PORT`: a lab measurement server with the same API as speed.cloudflare.com. Line rate, delay, jitter
  and failure modes are set with `/__ctl`.
* `?sp_server=URL&sp_backup=URL` on localhost: run the page with one lab server as the main server and another as the backup;
  set `mode=down` on the main one during a test to check the switch to the backup.
* `sp_one.py DOWN UP RTT [server|cdp] [saver]`: one real test of the page under controlled conditions; prints the
  measured values as JSON.
* `sp_accuracy.sh`: the accuracy programme. `sp_accuracy.jsonl` has the recorded runs from 23 Dec 2026.
* `sp_ui.py`: the functional browser suite (Chromium). It uses `sp_bridge.py`, a local stand-in for the `speedtest`
  Edge Function that calls the real database functions.
* `t_speed.sql`: database tests (run with psql; everything is rolled back).

See `SPEED-TEST.md` for the results.
