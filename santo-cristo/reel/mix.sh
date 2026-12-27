set -e
cd "$(dirname "$0")/build"
# compás de 3 s: se repite medio compás de tambor para que el golpe final caiga en 31,05 s
ffmpeg -v error -y -i ../audio/march.mp3 -filter_complex "[0:a]aresample=48000,aformat=channel_layouts=stereo,asplit[x][y];[x]atrim=0.45:5.98,asetpts=PTS-STARTPTS[p];[y]atrim=4.46:34,asetpts=PTS-STARTPTS[q];[p][q]acrossfade=d=0.02:c1=tri:c2=tri" music.wav
ffmpeg -v error -y -i ../audio/voice.mp3 -i music.wav -filter_complex "
[0:a]aresample=48000,aformat=channel_layouts=stereo,loudnorm=I=-15:TP=-2:LRA=7,aresample=48000,adelay=150:all=1,apad=whole_dur=33,atrim=0:33,asplit[v][k];
[1:a]atrim=0:33,equalizer=f=2200:t=q:w=0.7:g=-5,volume='if(lt(t,22.8),0.55,if(lt(t,30.6),max(0.21,0.55-(t-22.8)*0.3),min(0.8,0.21+(t-30.6)*1.4)))':eval=frame,apad=whole_dur=33[m];
[m][k]sidechaincompress=threshold=0.03:ratio=3:attack=30:release=350[d];
[v][d]amix=inputs=2:normalize=0,afade=t=out:st=32.4:d=0.6,alimiter=limit=0.8:level=0,aresample=48000,apad=whole_dur=33[o]" -map "[o]" -t 33 premix.wav
G=$(ffmpeg -hide_banner -nostats -i premix.wav -af ebur128=peak=true -f null - 2>&1 | tail -12 | awk '/I:/{print -14-$2}')
ffmpeg -v error -y -i premix.wav -af "volume=${G}dB,alimiter=limit=0.82:level=0,aresample=48000,apad=whole_dur=33" -t 33 mix.wav
ffmpeg -hide_banner -nostats -i mix.wav -af ebur128=peak=true -f null - 2>&1 | grep -E " I:|Peak:" | tail -2
