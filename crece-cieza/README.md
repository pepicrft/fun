# Cieza crece

https://fun.pepicrft.me/crece-cieza/

The real Cieza as a floating island in 3D. Draw on the valley and a new neighbourhood grows there; draw past the edge and new land appears to hold it. Built with Three.js, and inspired by [City](https://typo.toys/city/) by Piers Cowburn.

The terrain, the aerial photo, the river, 9,000 building footprints, and the heights of most buildings and trees are open data. What you draw is invented. Sources and licenses are in [`public/creditos.txt`](public/creditos.txt).

## Develop

```sh
npm ci
npm run build
python3 -m http.server --directory public
```

`npm run build` writes `app.js`, `app.css` and `fonts/` into `public/`. They are not committed.

- `src/land.js` is the shape of the ground, both real and added.
- `src/city.js` is what grows. Each style is an endless town plan, and a stroke reveals the lots it touches, so the same strokes always give the same city.
- `src/link.js` packs a city into the link: its strokes, not its buildings. Changing the plans in `city.js` changes the cities behind old links.
- `src/detail.js` loads the 25 cm aerial photo in tiles, only around what you are looking at.
- `src/scene.js` and `src/materials.js` draw it all. The map is cut into 500 m pieces, so what is off screen is not drawn, and distant trees use eight triangles.

## Map data

`public/mapa.*`, `public/foto*.webp` and the 30 MB of tiles in `public/detalle/` are generated. You only need this to refresh them or move the map:

```sh
pip install numpy pillow scipy shapely pyproj tifffile
bash tools/fetch.sh /tmp/cieza
python -I tools/build_map.py /tmp/cieza public
```

## Reel

[`reel/crece-cieza-reel.mp4`](reel/crece-cieza-reel.mp4) is the 32-second vertical ad. The voice and the music in `reel/audio/` were generated with ElevenLabs. Rendering needs `ffmpeg` and a browser with WebGL.

```sh
bash reel/prepare.sh
node reel/serve.cjs
```

Open http://localhost:8201 in a 1080×1920 window at 1x scale and leave it running until the server prints `/done`. Add `?frames=95,506` to render only some frames, or `?range=0,480` for part of the video. Then run `bash reel/encode.sh`.
