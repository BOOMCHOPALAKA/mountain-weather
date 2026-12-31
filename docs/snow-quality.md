# Snow quality estimate: methods, sources and gaps

Scott, 2026-12-29. This note records what the quality tag on each card and Best's Conditions are based on. The code is `snowKind()` and `surfaceNow()` in `best.js` and `quality()` in `totals.js`. Tests: `tests/ski-quality.mjs` and `tests/ski-surface.mjs`, which run on saved files in `tests/fixtures/wx/`.

## What the app does

1. **New snow due (1 in or more in the next 24 h).** The app averages the temperature at the spot's elevation over the hours that snow, weighted by snowfall. 28°F or colder is dry, 28 to 32°F is dense, and 32 to 34°F is heavy and wet. Above 34°F, or above 32°F with the snow level over the spot, it shows rain.
2. **No new snow due.** The app reads the surface from the last 72 h of snowfall, temperature and freezing level, plus wind and cloud where the file has them. The rules are checked in this order:
   - Wet surface, or rain on snow: it is 33°F or warmer now, or has been for the last 3 hours.
   - Wind-affected: 2 in or more of dry snow fell, then the wind blew 15 mph or more for 3 or more hours.
   - Recent snow: 2 in or more fell since the last thaw.
   - Crust: a thaw, then a refreeze. It is called a rain crust, a sun crust or a melt-freeze crust, depending on what the thaw looked like.
   - Soft, thawed snow: a thaw with no refreeze yet.
   - Sun crust: a clear afternoon at 28°F or warmer, then a night at 25°F or colder.
   - Sugary, faceted snow: 3 or more clear, cold nights.
   - Otherwise: cold settled snow, or packed old snow.

The tag is a model estimate, not an observation.

## What counts as a powder day

There is no official standard. The [NWS glossary](https://forecast.weather.gov/glossary.php?letter=p) defines "powder snow" ("Dry, loose, unconsolidated snow") but has no "powder day" entry, and the [avalanche.org encyclopedia](https://avalanche.org/avalanche-encyclopedia/) has none either (both checked 2026-12-29). Resorts and forecasters use different numbers. The app calls it a powder day at 6 in or more of new snow in the next 24 h (`POW_IN` in `best.js`), which matches OpenSnow's powder alert. The added rule that the snow falls at 28°F or colder is our own cutoff, from the dry band above, not from OpenSnow. Fresh snow under 6 in, or snow warmer than 28°F, gets a different tag.

- [OpenSnow, how to read the 10-day chart](https://support.opensnow.com/faq/how-to-read-the-10-day-weather-chart): its powder alert is a forecast of 6 in or more from the previous night and the current day. This is the number we match.
- [OpenSnow, Powder Quality](https://opensnow.com/news/post/new-powder-quality): its best powder rating wants 10 in or more, plus fluffy snow from cold temperatures and light to moderate wind. It says wet or dense snow lowers the rating even when the totals are high.
- [SnowBrains, how much does it need to snow for a powder day](https://snowbrains.com/how-much-does-it-need-to-snow-for-it-to-be-considered-a-powder-day): "there is no single answer to this question", and the answer varies by region.

Each tag's tip says what it means and how we estimate it, in 2 sentences or fewer (`QUALITY_TIP` in `tips.js`, pinned by `tests/ski-tipcopy.mjs`).

## What the sources say, and how it maps to our data

| Method | Source | What it says | Our data | Status |
|---|---|---|---|---|
| Rain/snow temperature threshold | [Jennings et al. 2018, Nature Communications](https://www.nature.com/articles/s41467-018-03629-7) | The 50% rain/snow air temperature averages 1.0°C (34°F) across 6,883 stations. It ranges from 0.7°C at 90 to 100% humidity to 4.5°C at 40 to 50% humidity. | `temperature_2m` at the spot's elevation. We have no humidity. | 34°F matches the humid case. In dry air, snow can fall above 34°F, and we would call it rain. |
| Wet-bulb snow level | [NWS Western Region TA, Van Cleave et al., "Snow Level in the NWS Western Region"](https://www.weather.gov/media/wrh/online_publications/TAs/TA1901.pdf) | Mixed precipitation was most likely at a wet-bulb temperature of 0 to 1°C (Salt Lake City, about 230 soundings). The NWS Western Region snow level is the height of the 0.5°C wet bulb. | `freezing_level_height` (dry bulb, 0°C). Snow level = freezing level minus 1,000 ft. | Approximate. A wet bulb needs humidity. |
| Snow-to-liquid ratio, Kuchera | [Rosenow, Reeves and Tripp 2023, Weather and Forecasting (NOAA NSSL)](https://repository.library.noaa.gov/view/noaa/55878); [Pivotal Weather guide](https://home.pivotalweather.com/guides/snowfall) | SLR = 12 + (271.16 K − Tmax), or 12 + 2 × (271.16 K − Tmax) when Tmax is warmer. Tmax is the warmest temperature from the surface to 500 hPa. No single SLR method won across 5 storms. | 2 m temperature only (the 30 places also have 900 to 800 hPa). | Our bands follow Kuchera's direction. With the 2 m temperature standing in for Tmax: 20°F gives about 17:1, 28°F about 12:1, 32°F about 8:1 and 34°F about 6:1. |
| Snow density, Roebber | [Roebber et al. 2003, Weather and Forecasting](https://doi.org/10.1175/1520-0434(2003)018%3C0264:ISFBDS%3E2.0.CO;2) | A neural network on sounding data classed snow density correctly in 60.4% of cases. 10:1 got 45.0% and climatology 41.7% (catalog abstract). | We have no soundings. | Not usable with our data. |
| SLR climatology | [Baxter et al. 2005](https://www.eas.slu.edu/CIPS/PUBLICATIONS/Baxter2005.pdf) | The US mean SLR is about 13:1, and it varies by region. Surface-temperature tables are "only marginally effective". | | Context only. |
| Open-Meteo snowfall | [Open-Meteo docs](https://open-meteo.com/en/docs) | `snowfall` is in cm. Dividing by 7 gives the water equivalent in mm, a fixed 7:1 ratio. | `snowfall` × 4 models, re-ratioed by ratio.js (2026-12-31) | Open-Meteo's depths do not change with temperature. Since 2026-12-31 the app converts them back to water and applies a Kuchera-style ratio from each model's 2 m temperature, clamped to 7:1 to 15:1. |
| Melt-freeze and rain crusts | [avalanche.org: rain crust](https://avalanche.org/avalanche-encyclopedia/snowpack/snow-metamorphism/melt-freeze-processes/rain-crust/) | Rain freezes on the snow surface on all aspects below the rain/snow line. Many rain crusts are classed as melt-freeze crusts. Melt-freeze crusts form from rain, sun or warm air, then a refreeze. | Temperature history. We have no past precipitation. | Rain is inferred: warm hours within 6 h of snowfall, under cloud, with the snow level above the spot. |
| Sun crust and aspect | [avalanche.org: sun crust](https://avalanche.org/avalanche-encyclopedia/snowpack/snow-metamorphism/melt-freeze-processes/sun-crust/) | A melt-freeze crust from solar warming. It forms only on slopes that get substantial sun, depending on aspect, steepness and shade. | `cloud_cover`, but only from today's midnight. | Called only when past cloud is known. The 28°F afternoon and 25°F night thresholds are our judgment, not from a source. |
| Near-surface facets | [avalanche.org: near-surface facets](https://avalanche.org/avalanche-encyclopedia/snowpack/weak-layer/persistent-weak-layers/facets/near-surface-facets/) | Facets form from strong temperature gradients at the surface during several days of cold, clear weather. | Temperature history and past cloud. | Needs past cloud. Without it, the tag reads "Cold settled snow". |
| Wind-affected snow | [avalanche.org: wind slab](https://avalanche.org/avalanche-encyclopedia/avalanche/avalanche-problems/wind-slab/); [Li and Pomeroy 1997, J. Applied Meteorology](https://doi.org/10.1175/1520-0450(1997)036%3C0205:EOTWSF%3E2.0.CO;2) | Wind moves snow from upwind sides and drifts it on downwind sides. Transport thresholds are about 7.7 m/s (17 mph) for dry snow and 9.9 m/s for wet snow (from a 2021 paper citing Li and Pomeroy, not checked against the original). | `wind_speed_10m` from today's midnight, at mid mountain. Ridge wind is stronger. | 15 mph for 3 hours, on snow that fell at 30°F or colder. 15 mph is our judgment, set a little below the 17 mph dry-snow threshold because mid-mountain wind runs lower than ridge wind. |

## What is missing, and what it would cost

Costs use the repo's weighting formula (`omWeight` in `wxstatic.js`). Open-Meteo counts more than 10 variables, or more than 14 days, as extra calls ([pricing](https://open-meteo.com/en/pricing)). The 30 places refresh hourly and the 268 areas every 6 h. Today's total is 5,992 weighted calls a day (4,912 forecast and aux, 1,080 bands, computed with `omWeight`), against a free limit of 10,000.

| Add | What it gives | Calls a day |
|---|---|---|
| `past_days=3` on the aux request (added 2026-12-29) | Past wind and cloud, so sun crust, facets and wind on earlier days work everywhere | +0 (7 days, same variables) |
| `precipitation` on aux (best model) | Rain on snow read from data instead of inferred, plus rain now hour by hour | +179 |
| `relative_humidity_2m` (or `dew_point_2m`) on aux | Wet bulb and the humidity-dependent rain/snow threshold (Jennings) | +179 |
| `precipitation` on the 4-model forecast | Liquid amounts per model: a temperature-based SLR for depth, and model spread on rain | +717 |
| `shortwave_radiation` on aux | Sun on the snow directly, instead of reading it from cloud | +179 |

`past_days=3` is in. Still open: `precipitation` and `relative_humidity_2m` on aux, for +358 a day (about 6,350 in total), waiting on Scott.

## Not checked yet

No forecast here has been checked against what people reported on the snow. NWAC public observations would be the first place to compare.
