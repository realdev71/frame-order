# Frame order

The entry point is `order.js`. Node.js 24 runs the TypeScript solver in `src/` directly. The only production npm dependency is `pngjs`. Tesseract reads plain number cards locally.

I started with visual similarity. Frames with similar thumbnails often belong together, but a character returning to an earlier pose can trick that comparison. The solver also checks whether small blocks still have exactly the same pixel samples. A third signal tracks where the picture changes against the clip's median background. I group identical visible frames and put every original filename back in the output.

I join the closest available endpoints and reject edges that would make a branch or cycle. For up to 512 distinct frames I compare every pair, then try reversing sections to shorten the path. For longer clips I sort on average color and eight projections to find likely neighbors, then score those pairs in full.

## What worked and what broke

Each row measures consecutive pairs in the playback order. The last column also counts a correct pair played backward. I used the original names for Grist's sample and assigned new names to the other clips.

| Clip | Forward pairs | Neighbors in either direction |
| --- | ---: | ---: |
| Grist digits | 4/4 | 4/4 |
| Handheld plant, ImageIO realshort | 35/35 | 35/35 |
| Big Buck Bunny excerpt | 90/124 | 114/124 |
| QuickTime logo | 53/59 | 54/59 |
| Inkscape screen recording, every third frame | 10/41 | 27/41 |
| Alternating AV1 test pattern | 1/14 | 1/14 |
| OpenCV timecode clip, resized to 480 pixels wide | 0/9 | 9/9 |
| Generated 600-frame progress sequence | 599/599 | 599/599 |

The timecode clip came back exactly backward. For ordinary video, similarity gives the same score in either direction. I look for a fade from black, marks accumulating on a stable background, or a change in compression artifacts near an endpoint. Short runs of plain number cards use OCR if every value forms a consecutive sequence. In the alternating test pattern the background drowned out the motion. A screen returning to the same view can also put frames from different parts of a recording side by side.

## Run

```sh
docker build -t frame-order .
docker run --rm --network none -v "$PWD/examples/digits:/frames:ro" frame-order
```

For local development, install Node.js 24 and Tesseract with English language data, then run the following commands.

```sh
npm ci
npm run typecheck
npm test
node order.js examples/digits
```

To score another clip, extract PNGs with zero-padded chronological filenames and run `node evaluate.js DIRECTORY`. It shuffles filenames in a temporary directory and checks every input appears exactly once. I tested the default CLI entry point with a read-only frame mount and socket creation blocked. Docker was unavailable for a full image build.

Public samples come from [Grist](https://github.com/gristlabs/frame-order), [ImageIO](https://github.com/imageio/imageio-binaries/tree/master/images), [OpenCV](https://github.com/opencv/opencv_extra/tree/4.x/testdata/highgui/video), and the Inkscape extensions tutorial screen recording `Text_Ext_Moment_of_truth.gif`.
