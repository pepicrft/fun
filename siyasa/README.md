# Siyâsa, 1243

https://fun.pepicrft.me/siyasa/

A boy runs through Siyâsa, the Andalusi town above Cieza, in the browser. The years run backwards while it loads. You can enter all 18 excavated houses and ten invented ones, watch people cook, grind, weave and work esparto grass, listen to the neighbours talk or talk to them, bump into them, jump, kick a basket or break a jug, and climb to the castle, where you can go up the tower, look into the granary and the cistern, and a button makes the Cieza of today rise from the valley. Built with Three.js, for phones first.

The plan of the excavated quarter, the use of its rooms and many floor levels are archaeology. Roofs, upper windows and arches follow the published reconstruction of house 10. Many doorways were widened, and a few added, so that nobody gets stuck. The castle has the parts the archaeologists describe (two enclosures, a tower with an arrow slit and three horseshoe windows, a vaulted cistern of three bays, a porch), but their position and size are a proposal. The surrounding houses, the plants and rocks of the hill, the furniture, the market, the people and what they say are invented. Sources and licenses are in [`public/creditos.txt`](public/creditos.txt), and the page says the same in its info panel.

The ATARAL plan may be used for teaching and research with credit. Ask its authors before any commercial use.

## Develop

```sh
npm ci
npm run build
python3 -m http.server --directory public
```

`npm run build` writes `app.js`, `app.css` and `fonts/` into `public/`. They are not committed.

Add `?v=x,z,yaw,pitch` to open on an exact spot, in metres and radians, and `?luz=alba`, `dia`, `tarde` or `noche` to choose the hour.

- `src/main.js` is the boy, the camera, the controls and the page.
- `src/place.js` knows the ground: heights, walls, light on people, free spots and routes.
- `tools/castle.py` builds the inside of the castle. The tower has one room over another, so `place.js` takes the height you are at.
- `src/life.js` fills each room by its use. It is where people, animals and jars are placed.
- `src/talk.js` runs the conversations. The lines are in `src/voces.json`.
- `src/crowd.js` gives people a body: they step aside, stagger, look round and answer. `src/loose.js` moves whatever can be kicked, and breaks the clay.
- `src/people.js` plays the loops of movement. They are vertex positions in a texture, so cloth moves too.
- `src/film.js` finishes the picture: shade where things meet, glow and colour. Phones skip the shade, and `relief` in `src/world.js`, which sinks the joints and cracks near the eye.
- `src/world.js` and `src/light.js` draw the town. Sky light, bounced sun and lamps are baked per vertex; direct sun is live.
- `src/today.js` is modern Cieza, `src/map.js` the round map and `src/audio.js` the sound.

## Generated data

Everything in `public/` except `index.html`, `creditos.txt`, `og.jpg` and `audio/` comes from `tools/`. You only need this to change the town or its people. The world takes about nine minutes on 16 cores, and the people about three.

```sh
pip install numpy scipy shapely pyproj tifffile pillow pymupdf opencv-python-headless scikit-image mapbox-earcut embreex trimesh numba
python tools/build_world.py 317_01.pdf terrain.tif river.json public
python tools/people.py <makehuman data> <makehuman system assets> public
python tools/textures.py <poly haven textures> <poly haven skies> public
python tools/cieza.py ../crece-cieza/public terrain.tif public
```

- `317_01.pdf` is the plan of the quarter in ATARAL, inventory number 317.
- `terrain.tif` is coverage `Elevacion25830_5` of the IGN service `servicios.idee.es/wcs-inspire/mdt`, x 636200 to 640200 and y 4230500 to 4234500.
- `river.json` is what Overpass returns for `way[waterway=river]` in 38.200,-1.460,38.260,-1.385 with `out geom`.

The music, sounds and voices in `public/audio/` were made with ElevenLabs. Each neighbour was recorded in one take, with the lines in the order of `src/voces.json`. `python tools/voces.py <takes> .` cuts the takes into `public/audio/v/` and writes the length of each line to `src/voces-tiempos.json`.
