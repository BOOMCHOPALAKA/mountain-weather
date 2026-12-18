# Ski snow totals: plan

Design: chopOS "Mountain Weather Page - Ski Snow Totals - Design" (approved by Scott 2026-12-17, "yes").

## Facts checked 2026-12-17
- Open-Meteo `/v1/forecast` with `models=ecmwf_ifs,gfs_seamless,icon_seamless,gem_seamless`, `past_days=3`, `forecast_days=10`, hourly `snowfall,freezing_level_height,temperature_2m` returns per-model series (inches, ft, F). ICON stops at about 7.5 days (nulls).
- Open-Meteo geocoding `countryCode=US` works for towns.
- OpenSkiMap `ski_areas.geojson` (21 MB, CORS open) is too big for a phone fetch: `scripts/build_ski_areas.py` cuts it to `ski-areas.json` (530 operating US downhill areas, name, state, lat, lon, base and top ft, 29 KB).
- NRCS AWDB `stations?stationTriplets=*:*:SNTL` returns 919 stations with lat/lon, CORS open. WA resorts already carry their SNOTEL station in places.json.
- Open-Meteo has no snow level variable. Snow level = freezing level minus 1,000 ft, labeled as an estimate.

## Tasks
1. `ski-areas.json` + build script. Check: Alta Ski Area UT present.
2. `totals.js`: fetch per spot (mid elevation of base/top), compute 24h / 5d / 10d per model, range bar low to high, mean; snow level next 24h; SNOTEL depth (place's station, else nearest SNTL within 25 mi); last 3 days strip (snowfall, snow level, freezing level, high/low). Check: Alta card renders numbers.
3. Search box: ski areas first (substring match), then Open-Meteo towns. Picking one saves it to favorites (`mw3:snow-favs` in localStorage), removable. Check: search "Alta" shows Alta Ski Area UT; pick adds a card that survives reload.
4. Wire into the Ski view above the existing landing (`#totals` section in index.html, shown only in Ski mode), styles in styles.css.
5. Proof: localhost, cmux browser at phone width, screenshots. Commit on `ski-snow-totals`; no push.
