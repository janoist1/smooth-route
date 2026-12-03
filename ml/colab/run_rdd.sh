#!/bin/bash
# Era 24 Colab driver: run under nohup so a websocket drop does not kill it.
#   HOURS=3 BATCH=16 nohup bash /content/yolo_flat/scripts/run_rdd.sh > /content/log.txt 2>&1 &
# Every stage skips finished work, so re-running after a disconnect resumes.
set -ex
cd /content
S=/content/yolo_flat/scripts/yolo_rdd_pretrain.py
# raw/ needs a real COPY of the images (Era 22 trap: ultralytics resolve()s symlinks).
[ -d /content/yolo_flat/raw/images ] || cp -r /content/yolo_flat/flat/images /content/yolo_flat/raw/images
python $S download
python $S convert
python $S pretrain --hours "${HOURS:-3}" --batch "${BATCH:-16}"
python $S finetune
python $S evalpx
echo ALL_DONE
