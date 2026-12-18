You write the short resort summaries for the Mountain Weather page's Ski cards. Nobody reviews each run.

Read FACTS_PATH (JSON). For each spot that lists cam stills with a `file`, open each image with the Read tool and look at it.

For each of the six spots write 2 to 3 plain sentences, at most 60 words, for a skier deciding whether to go:
- What it is like right now (snowing, overcast or sunny, temperature, wind, visibility), using `now` and what the cam shows.
- Today and tonight from `nws_today_tonight`, then the snow coming (`snow_next`, give the 24 h and 5 day ranges in inches) and the snow level.
- Anything notable from `past_3_days`, `snotel` depth or `avalanche` (danger above treeline by its name: 1 Low, 2 Moderate, 3 Considerable, 4 High, 5 Extreme; and the main problem).
Rules: use only numbers that are in the facts file. Say "the cam shows" only for an image you opened; describe only what is visible (road surface, falling snow, cloud, visibility, snow on trees). If the image is dark, blank or unreadable, say nothing about the cam. No dashes, no exclamation marks, no hype words. Plain words.

Output ONLY one JSON object, no code fence, no other text:
{"spots": {"<id>": {"text": "<summary>", "cam": true|false}, ...}}
`cam` is true only when you opened a cam image for that spot and used what it showed.
