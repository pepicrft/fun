set -e
cd "$(dirname "$0")/build"
# The music runs at 104 bpm, 2.3077 s per bar. Two bars go, so the final hit lands at 30 s, on the closing card.
ffmpeg -v error -y -i ../audio/music.mp3 -filter_complex "[0:a]aresample=48000,aformat=channel_layouts=stereo,asplit[x][y];[x]atrim=0:23.087,asetpts=PTS-STARTPTS[p];[y]atrim=27.682,asetpts=PTS-STARTPTS[q];[p][q]acrossfade=d=0.02:c1=tri:c2=tri" music.wav
ffmpeg -v error -y -i ../audio/voice.mp3 -i music.wav -filter_complex "
[0:a]aresample=48000,aformat=channel_layouts=stereo,loudnorm=I=-15:TP=-2:LRA=7,aresample=48000,adelay=100:all=1,apad=whole_dur=32,atrim=0:32,asplit[v][k];
[1:a]atrim=0:32,equalizer=f=2200:t=q:w=0.7:g=-5,volume='if(lt(t,9.2),0.75,if(lt(t,18.4),0.5,if(lt(t,29.5),0.32,min(0.8,0.32+(t-29.5)*1.4))))':eval=frame,apad=whole_dur=32[m];
[m][k]sidechaincompress=threshold=0.03:ratio=3:attack=30:release=350[d];
[v][d]amix=inputs=2:normalize=0,afade=t=out:st=31.4:d=0.6,alimiter=limit=0.8:level=0,aresample=48000,apad=whole_dur=32[o]" -map "[o]" -t 32 premix.wav
G=$(ffmpeg -hide_banner -nostats -i premix.wav -af ebur128=peak=true -f null - 2>&1 | tail -12 | awk '/I:/{print -14-$2}')
ffmpeg -v error -y -i premix.wav -af "volume=${G}dB,alimiter=limit=0.82:level=0,aresample=48000,apad=whole_dur=32" -t 32 mix.wav
ffmpeg -hide_banner -nostats -i mix.wav -af ebur128=peak=true -f null - 2>&1 | grep -E " I:|Peak:" | tail -2
