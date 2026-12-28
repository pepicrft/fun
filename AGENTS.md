# fun

Each experiment lives in its own top-level folder, named after its path on https://fun.pepicrft.me. `santo-cristo/` is served at `/santo-cristo/`.

## Adding an experiment

- Put it in `<name>/`, with the files to serve in `<name>/public/`.
- Use relative URLs, because it is served from a subpath.
- Add a row to `README.md`, which is the directory of experiments, and a card to `index.html`, the home page.

## Publishing on Cloudflare

Everything is published to one Cloudflare Pages project. Do not create a project or a DNS record per experiment.

- Account: `pepicrft` (personal)
- Project: `fun-pepicrft`
- Domain: `fun.pepicrft.me`
- Production branch: `main`

The project uses direct upload and is not connected to Git, so **pushing to this repository does not publish anything**. Ask Pedro before you publish to production.

**Each deployment replaces the whole site.** Upload the home page and every experiment every time, or the missing paths disappear. `/cieza/` and `/semana-santa/` are live, but their source is not in this repository, so copy them from production first.

From the repository root:

```sh
rm -rf dist && mkdir -p dist/santo-cristo dist/crece-cieza dist/siyasa dist/cieza dist/semana-santa
cp index.html dist/

for e in santo-cristo crece-cieza siyasa; do
  (cd $e && npm ci && npm run build)
  cp -r $e/public/. dist/$e/
done

for f in cieza/index.html cieza/poster.jpg semana-santa/index.html semana-santa/marcha.wav; do
  curl -fsSL "https://fun.pepicrft.me/${f%index.html}" -o "dist/$f" || echo "FAILED $f"
done
```

Stop if a file failed. Before you deploy, compare `dist/` with the file list of the current production deployment, in case something was published from elsewhere.

Deploy a preview first by passing any branch other than `main`, and check every path on the preview URL. Then deploy to production:

```sh
npx wrangler pages deploy dist --project-name fun-pepicrft --branch preview
npx wrangler pages deploy dist --project-name fun-pepicrft --branch main
```

After publishing, check that the home page and every experiment still load on `fun.pepicrft.me`.
