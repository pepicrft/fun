# Santo Cristo de Cieza en 3D

A 3D customizer of the Santísimo Cristo del Consuelo de Cieza, built with Three.js: https://fun.pepicrft.me/santo-cristo/

It is an artistic recreation. It is not a scan of the carving and has no link to the brotherhood. Asset credits and licenses are in [`public/creditos.txt`](public/creditos.txt).

## Develop

```sh
npm ci
npm run build
npx esbuild --servedir=public
```

`npm run build` writes `app.js`, `app.css` and `fonts/` into `public/`. They are not committed.

`tools/build_body.py` generates `body.bin.gz`, `skin.webp` and `lips.webp` in `public/` from the MakeHuman base mesh. You only need it to change the anatomy.

## Reel

[`reel/santo-cristo-reel.mp4`](reel/santo-cristo-reel.mp4) is the 33-second vertical ad. The voice and the march in `reel/audio/` were generated with ElevenLabs. Rendering needs `ffmpeg`, Python 3 and a browser with WebGL.

```sh
bash reel/prepare.sh
node reel/serve.cjs
```

Open http://localhost:8200 and leave it running until the server prints `/done`. It renders 990 frames, which took about 25 minutes on a 16-core machine without a GPU. Add `?frames=95,506` to render only some frames. Then encode the video:

```sh
bash reel/encode.sh
```
