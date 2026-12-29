# Launch video

`site/media/cante-launch.mp4` (20 s, 1080p, no sound) is drawn frame by frame by `render.py`
with Pillow and encoded with ffmpeg.

```sh
python3 render.py ../../site/media/cante-launch.mp4          # full video, about 1.5 minutes
python3 render.py /tmp/x.mp4 5.5 13                          # just save stills at those seconds
```

Needs Python 3 with Pillow, ffmpeg, and the Inter and DejaVu Sans Mono fonts (paths at the top).
The terminal lines use real status codes and fields from a local run of the demo, with tokens
hidden. Change `PROMPT` and the `localhost:3000` URLs once the hosted demo has its domain.
