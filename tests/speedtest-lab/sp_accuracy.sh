#!/bin/bash
# Controlled accuracy programme. Each line of the output is one real test run (JSON).
OUT=/home/claude/uitest/sp_accuracy.jsonl; : > $OUT
run() { timeout 500 python3 /home/claude/uitest/sp_one.py "$@" >> $OUT 2>/dev/null || echo "{\"failed\": \"$*\"}" >> $OUT; }
for rep in 1 2; do
  for s in "1 0.5 80" "2 1 60" "5 2 50" "10 5 40" "25 10 30" "50 20 20" "100 40 15" "300 100 10" "500 200 8"; do run $s server; done
  for s in "2 1 60" "10 5 40" "25 10 30"; do run $s cdp; done
done
run 50 20 20 server saver
echo DONE >> $OUT
