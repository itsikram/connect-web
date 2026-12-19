# The mood network

`src/utils/expressionClassifier.js` turns a face into a mood with a small
network (`FACE_MODEL` in that file). These scripts train it and measure the
classifier. The app uses the same file: after a change, run
`node scripts/sync-expression-classifier.js` in the app.

## What it was trained on

909 clips of 91 actors from [CREMA-D](https://github.com/CheyneyComputerScience/CREMA-D)
(Cao et al., 2014), all of them talking, picked because at least 80% of people
who saw the face without sound named the mood the actor played. The database is
under the Open Database License 1.0 and its contents under the Database
Contents License 1.0. The repository holds only the network's weights and
`src/utils/testing/averageFaces.json`, means over many actors; no clip and no
one's face. The authors ask users to fill in the form linked in their README.

CREMA-D has no surprised faces. Those are made up from what surprise does to a
face (`surprised()` in `train.py`), so that mood is the least tested one.

## How good it is

Measured with the real classifier file, every person read by a network that
never saw them (December 2026):

| | A mood shown is the right one (per clip) | (of the time on screen) |
| --- | --- | --- |
| After a few seconds with the person | 96.4% | 98.4% |
| From the first frame | 95.0% | 94.4% |
| After "Teach it your face" | 93.1% | 96.2% |
| The rules used before (December 2026) | 19.9% | 23.3% |

It gets there by staying "Neutral" when it is not sure, which on these light,
talking expressions is most of the time (a mood was shown on 192 of 736 clips
that had one). If it had to name something on every clip it would be right
76.8% of the time; one person looking at CREMA-D's faces is right 57% of the
time over all clips. A clear face held for a moment is named within about 0.4 s.

`ENTER_PROBABILITY` is the trade-off: lower shows more moods and more wrong ones.
`PERSONAL_WEIGHT` is one too: with 3 instead of 1.5 a taught face is named on 274
instead of 218 of 660 clips, but right 90.1% instead of 93.1% of the time; with 6,
81.6%.

## Doing it again

Needs Python with `numpy`, `opencv-python` and `mediapipe`. Work in a folder
outside the repository:

```
python pick_clips.py <CREMA-D>/processedResults/tabulatedVotes.csv
python extract.py <folder with the .flv clips> <face_landmarker.task>
python train.py --write
node replay.mjs known
node replay.mjs first
node replay.mjs taught
```

`faceVector()` in the classifier and `face_vectors()` in `train.py` must stay the same.
