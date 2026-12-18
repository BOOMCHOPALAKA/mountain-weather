"""Build ski-areas.json (US downhill ski areas) from OpenSkiMap's ski_areas.geojson.
Usage: python3 scripts/build_ski_areas.py /path/to/ski_areas.geojson
Source: https://tiles.openskimap.org/geojson/ski_areas.geojson (ODbL, OpenSkiMap/OpenStreetMap contributors)."""
import json, sys

def centroid(g):
    if g["type"] == "Point":
        return g["coordinates"]
    pts = []
    def walk(c):
        if isinstance(c[0], (int, float)): pts.append(c)
        else:
            for x in c: walk(x)
    walk(g["coordinates"])
    return [sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts)]

d = json.load(open(sys.argv[1]))
out = []
for f in d["features"]:
    p = f["properties"]
    if not p.get("name") or "downhill" not in (p.get("activities") or []): continue
    if p.get("status") not in (None, "operating"): continue
    us = [pl for pl in p.get("places") or [] if pl.get("iso3166_1Alpha2") == "US"]
    if not us: continue
    st = (us[0].get("iso3166_2") or "US-").split("-")[1]
    s = p.get("statistics") or {}
    top, base = s.get("maxElevation"), s.get("minElevation")
    if top is None or base is None: continue
    lon, lat = centroid(f["geometry"])
    out.append([p["name"], st, round(lat, 4), round(lon, 4), round(base * 3.28084), round(top * 3.28084)])
out.sort(key=lambda r: r[0].lower())
json.dump({"_note": "name, state, lat, lon, base_ft, top_ft. From OpenSkiMap (ODbL), scripts/build_ski_areas.py.", "areas": out},
          open("ski-areas.json", "w"), separators=(",", ":"))
print(len(out))
