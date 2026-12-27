#!/bin/bash
# Encodes the 990 rendered frames and the mix into santo-cristo-reel.mp4.
set -e
cd "$(dirname "$0")/build"
n=$(ls frames | wc -l)
[ "$n" -eq 990 ] || { echo "Expected 990 frames, found $n"; exit 1; }
V="-vf scale=in_range=pc:out_range=tv:out_color_matrix=bt709,format=yuv420p -c:v libx264 -preset slow -b:v 4450k -maxrate 9M -bufsize 12M -profile:v high -color_primaries bt709 -color_trc bt709 -colorspace bt709 -color_range tv"
ffmpeg -v error -y -framerate 30 -i frames/%04d.jpg $V -pass 1 -an -f null -
ffmpeg -v error -y -framerate 30 -i frames/%04d.jpg -i mix.wav -map 0:v -map 1:a $V -pass 2 -c:a aac -b:a 192k -ar 48000 -movflags +faststart -t 33 ../santo-cristo-reel.mp4
