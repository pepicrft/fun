#!/usr/bin/env bash
# Downloads the open data that build_map.py turns into public/. Usage: fetch.sh <dir>
set -euo pipefail
out=$1
mkdir -p "$out/catastro" "$out/photo"
wcs='https://servicios.idee.es/wcs-inspire/mdt?service=WCS&version=2.0.1&request=GetCoverage&format=image/tiff'
curl -fsS -o "$out/terrain.tif" "$wcs&CoverageId=Elevacion25830_5&subset=x(636200,640200)&subset=y(4231500,4235500)"
# Heights above the ground from the first LiDAR survey, 2.5 m per cell: e is buildings, v is vegetation.
for c in e v; do
	curl -fsS -o "$out/$c.tif" "https://wcs-mds.idee.es/mds?service=WCS&version=2.0.1&request=GetCoverage&coverageId=mdsn_${c}025&format=image/tiff&subset=x(636200,640200)&subset=y(4231500,4235500)"
done
for x in 636200 637200 638200 639200; do for y in 4231500 4232500 4233500 4234500; do
	curl -fsS --retry 3 -o "$out/photo/$x-$y.jpg" "https://www.ign.es/wms-inspire/pnoa-ma?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=OI.OrthoimageCoverage&STYLES=&CRS=EPSG:25830&BBOX=$x,$y,$((x + 1000)),$((y + 1000))&WIDTH=4096&HEIGHT=4096&FORMAT=image/jpeg"
done; done
curl -fsS -A 'fun-pepicrft/1.0 (https://fun.pepicrft.me)' -o "$out/osm.json" https://overpass-api.de/api/interpreter --data-urlencode \
	'data=[out:json][timeout:60][bbox:38.200,-1.460,38.268,-1.385];(way[waterway];way[highway];way[railway];nwr[natural=water];);out geom;'

# The Catastro answers slowly and sometimes cuts a response short, so check each tile and retry.
tile() {
	local file="$1/catastro/$2-$3.gml"
	for _ in 1 2 3 4; do
		curl -s -m 90 -o "$file" "http://ovc.catastro.meh.es/INSPIRE/wfsBU.aspx?service=wfs&version=2&request=getfeature&TYPENAMES=BU.BUILDINGPART&SRSNAME=EPSG::25830&bbox=$2,$3,$(($2 + 500)),$(($3 + 500))" || true
		if tail -c 200 "$file" | grep -q 'FeatureCollection>\|ExceptionReport>'; then return 0; fi
		sleep 3
	done
	echo "FAILED $2 $3" >&2
	return 1
}
export -f tile
for x in $(seq 636200 500 639700); do for y in $(seq 4231500 500 4235000); do echo "$out $x $y"; done; done |
	xargs -P 5 -L 1 bash -c 'tile "$@"' _
