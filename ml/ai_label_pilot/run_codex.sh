#!/usr/bin/env bash
# usage: run_codex.sh <model>  — 4 batches of ~25 sheets, sequential
cd "$(dirname "$0")"
M=$1
ls sheets/*.jpg | sort > /tmp/aipilot_all_$$.txt
split -l 25 /tmp/aipilot_all_$$.txt /tmp/aipilot_batch_${M}_
for b in /tmp/aipilot_batch_${M}_*; do
  n=$(basename $b)
  args=(); while read -r f; do args+=(-i "$f"); done < "$b"
  codex exec --skip-git-repo-check -C . -s read-only --ephemeral -m "$M" -c model_reasoning_effort="high" \
    "${args[@]}" -o "out/codex_${M}_${n##*_}.json" "$(cat prompt.md)" < /dev/null > "out/codex_${M}_${n##*_}.log" 2>&1
  echo "$M batch ${n##*_} exit $?"
done
