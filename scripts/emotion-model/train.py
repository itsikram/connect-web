"""Trains the network of src/utils/expressionClassifier.js.

usage: python train.py            measure: five networks, each kept from a fifth of the people
       python train.py --write    and put the network trained on everyone into the classifier

Writes models.json and replay.jsonl for replay.mjs. Needs only NumPy.
"""
import json
import os
import pickle
import re
import sys
from concurrent.futures import ProcessPoolExecutor

os.environ.setdefault('OPENBLAS_NUM_THREADS', '1')
import numpy as np

CLASSIFIER = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'src', 'utils', 'expressionClassifier.js')
MOODS = 'NHASFD'  # EXPRESSION_LABELS' order; Surprised is the seventh
SURPRISED = 6
FOLDS = 5
NETS = 2  # networks whose answers are averaged (stored as one wider network)
HIDDEN = 12

# --- the face vector, exactly as faceVector() makes it ----------------------
PAIRS = ['browDown', 'browOuterUp', 'cheekSquint', 'eyeBlink', 'eyeSquint', 'eyeWide', 'mouthDimple', 'mouthFrown',
         'mouthLowerDown', 'mouthPress', 'mouthSmile', 'mouthStretch', 'mouthUpperUp', 'noseSneer']
SINGLES = ['browInnerUp', 'jawOpen', 'mouthClose', 'mouthFunnel', 'mouthPucker', 'mouthRollLower', 'mouthRollUpper',
           'mouthShrugLower', 'mouthShrugUpper']
SHAPES = PAIRS + SINGLES
POINT_PAIRS = [(55, 285), (52, 282), (46, 276), (107, 336), (105, 334), (70, 300), (159, 386), (145, 374), (129, 358),
               (98, 327), (50, 280), (205, 425), (206, 426), (216, 436), (117, 346), (61, 291), (40, 270), (37, 267),
               (91, 321), (84, 314), (81, 311), (178, 402), (172, 397), (149, 378)]
MIDDLE_POINTS = [9, 168, 1, 2, 0, 13, 14, 17, 200, 152]


def face_vectors(clip):
    ix = {str(n): i for i, n in enumerate(clip['names'])}
    b = clip['b'].astype(float)
    height, width = clip['size']
    p = clip['l'].astype(float) * np.array([width, height, width])
    at = lambda i: p[:, i]
    norm = lambda v: np.linalg.norm(v, axis=1, keepdims=True)
    right = at(263) - at(33)
    scale = norm(right)
    right /= scale
    down = at(152) - (at(133) + at(362)) / 2
    down = down - (down * right).sum(1, keepdims=True) * right
    down /= norm(down)
    forward = np.cross(right, down)
    s = scale[:, 0]
    below = lambda i, j: ((at(i) - at(j)) * down).sum(1) / s
    apart = lambda i, j: norm(at(i) - at(j))[:, 0] / s
    lips = (at(13) + at(14)) / 2
    below_lips = lambda i: ((at(i) - lips) * down).sum(1) / s
    both = lambda a, c: (a + c) / 2
    distances = [
        -both(below(55, 133), below(285, 362)), -both(below(105, 133), below(334, 362)),
        -both(below(70, 33), below(300, 263)), apart(55, 285),
        both(apart(159, 145) / apart(33, 133), apart(386, 374) / apart(263, 362)), apart(61, 291),
        both(below_lips(61), below_lips(291)), both(below(61, 2), below(291, 2)), below(0, 2), below(152, 17),
        apart(0, 13), apart(14, 17), apart(13, 14), both(below(129, 133), below(358, 362)),
        both(below(145, 133), below(374, 362)), below(14, 2)]
    origin = (at(33) + at(263)) / 2
    place = lambda i: np.stack([((at(i) - origin) * axis).sum(1) / s for axis in (right, down, forward)], 1)
    points = []
    for i, j in POINT_PAIRS:
        points.append((place(i) + place(j) * [-1, 1, 1]) / 2)
    for i in MIDDLE_POINTS:
        points.append(place(i)[:, 1:])
    shapes = [both(b[:, ix[n + 'Left']], b[:, ix[n + 'Right']]) for n in PAIRS] + [b[:, ix[n]] for n in SINGLES]
    return np.concatenate([np.stack(shapes, 1), np.stack(distances, 1) * 5, np.concatenate(points, 1) * 8], 1)


def load():
    """Every clip as { f, e, a, t, v }; kept in vectors.pkl, as reading them takes a while."""
    saved = pickle.load(open('vectors.pkl', 'rb')) if os.path.exists('vectors.pkl') else {}
    for line in open('clips.txt'):
        mood, name = line.split()
        if name in saved or not os.path.exists(f'feat/{name}.npz'):
            continue
        clip = np.load(f'feat/{name}.npz')
        saved[name] = dict(f=name, e=mood, a=name[:4], t=clip['t'], v=face_vectors(clip))
    pickle.dump(saved, open('vectors.pkl', 'wb'))
    clips = [c for c in saved.values() if len(c['t']) >= 10]
    known = {c['a'] for c in clips if c['e'] == 'N'}
    return [c for c in clips if c['a'] in known]


# --- the network ------------------------------------------------------------
def softmax(z):
    e = np.exp(z - z.max(1, keepdims=True))
    return e / e.sum(1, keepdims=True)


def fit(x, y, seed, epochs=80, l2=0.05, noise=0.3, rate=0.02):
    """x -> tanh(HIDDEN) -> 7 moods, every mood counting the same. Noisy on purpose: few people, many numbers."""
    r = np.random.RandomState(seed)
    mean, scale = x.mean(0), x.std(0) + 1e-3
    z = ((x - mean) / scale).astype(np.float32)
    weight = (1 / np.maximum(1, np.bincount(y, minlength=7)))[y]
    weight = (weight / weight.sum()).astype(np.float32)[:, None]
    target = np.full((len(y), 7), 0.05 / 7, np.float32)
    target[np.arange(len(y)), y] += 0.95
    p = [r.randn(x.shape[1], HIDDEN) / np.sqrt(x.shape[1]), np.zeros(HIDDEN), r.randn(HIDDEN, 7) * 0.1, np.zeros(7)]
    p = [a.astype(np.float32) for a in p]
    m, v = [np.zeros_like(a) for a in p], [np.zeros_like(a) for a in p]
    for step in range(1, epochs + 1):
        q = z + noise * r.randn(*z.shape).astype(np.float32)
        a = np.tanh(q @ p[0] + p[1])
        e = (softmax(a @ p[2] + p[3]) - target) * weight
        back = (e @ p[2].T) * (1 - a * a)
        grads = [q.T @ back + l2 * p[0] / HIDDEN, back.sum(0), a.T @ e + l2 * p[2] / HIDDEN, e.sum(0)]
        now = rate * (0.1 + 0.9 * (1 - step / epochs))
        for i, g in enumerate(grads):
            m[i] = 0.9 * m[i] + 0.1 * g
            v[i] = 0.999 * v[i] + 0.001 * g * g
            p[i] = p[i] - now * (m[i] / (1 - 0.9 ** step)) / (np.sqrt(v[i] / (1 - 0.999 ** step)) + 1e-8)
    return mean, scale, p


def surprised(deltas, n, seed):
    """CREMA-D has no surprised faces, so they are made up from what surprise is (FACS 1+2+5+26: brows up, eyes
    wide, jaw dropped). The distances and points follow the blendshapes as they do in the recorded faces."""
    r = np.random.RandomState(seed)
    k = len(SHAPES)
    b, g = deltas[:, :k], deltas[:, k:]
    follow = np.linalg.solve(b.T @ b + np.eye(k) * 2, b.T @ g)
    rest = g - b @ follow
    ranges = dict(browInnerUp=(.35, .8), browOuterUp=(.3, .8), eyeWide=(.05, .45), jawOpen=(.1, .6), mouthFunnel=(0, .15),
                  mouthLowerDown=(0, .1), eyeBlink=(-.12, 0), browDown=(-.15, 0), eyeSquint=(-.3, 0))
    size = r.uniform(.6, 1.15, n)
    made = np.zeros((n, k))
    for name, (low, high) in ranges.items():
        made[:, SHAPES.index(name)] = r.uniform(low, high, n) * (size if high > 0 else 1)
    made += r.randn(n, k) * .03
    return np.concatenate([made, made @ follow + rest[r.randint(0, len(rest), n)]], 1)


def samples(clips):
    """Faces minus the resting face. Some also as in the first seconds, when that is not known yet."""
    neutral = {}
    for c in clips:
        if c['e'] == 'N':
            neutral.setdefault(c['a'], []).append(c)
    resting = np.stack([np.median(c['v'], 0) for mine in neutral.values() for c in mine])
    rest, spread = resting.mean(0), resting.std(0) + 1e-3
    r = np.random.RandomState(0)
    x, y, who, known = [], [], [], []
    for i, c in enumerate(clips):
        n = len(c['t'])
        pick = np.unique(np.linspace(int(n * .2), n - 1, 6).astype(int))
        own = ([o for o in neutral[c['a']] if o is not c] or neutral[c['a']])[0]
        first = np.clip(c['v'][0], rest - spread, rest + spread)
        some = pick[r.rand(len(pick)) < .4]
        x += [c['v'][pick] - np.median(own['v'], 0), c['v'][some] - first]
        y += [MOODS.index(c['e'])] * (len(pick) + len(some))
        who += [i] * (len(pick) + len(some))
        known += [True] * len(pick) + [False] * len(some)
    return np.concatenate(x), np.array(y), np.array(who), np.array(known), rest, spread


def train(job):
    x, y, seed = job
    made = surprised(x, len(x) // 7, seed)
    x, y = np.concatenate([x, made]), np.concatenate([y, np.full(len(made), SURPRISED)])
    nets = [fit(x, y, seed * 10 + k) for k in range(NETS)]
    mean, scale = nets[0][:2]
    parts = [n[2] for n in nets]
    return dict(mean=mean, scale=scale, hidden=np.concatenate([p[0] for p in parts], 1),
                hiddenBias=np.concatenate([p[1] for p in parts]), output=np.concatenate([p[2] for p in parts]) / NETS,
                outputBias=np.mean([p[3] for p in parts], 0))


def answer(net, x):
    return np.tanh((x - net['mean']) / net['scale'] @ net['hidden'] + net['hiddenBias']) @ net['output'] + net['outputBias']


def embed(net):
    """Puts the network between the FACE_MODEL_START and FACE_MODEL_END lines."""
    number = lambda v: re.sub(r'^(-?)0\.', r'\1.', f'{v:g}')

    def rows(values, pad):
        lines, line = [], ''
        for v in values:
            if len(line) + len(number(v)) > 108:
                lines.append(pad + line.rstrip())
                line = ''
            line += number(v) + ', '
        return '\n'.join(lines + [pad + line.rstrip()])

    out = ['// Trained on actors\' faces in CREMA-D (Cao et al., 2014;',
           '// github.com/CheyneyComputerScience/CREMA-D), database made available under',
           '// the Open Database License 1.0. No picture of anyone is in here, only the',
           '// network\'s weights.', '// prettier-ignore', 'const FACE_MODEL = {']
    for key, value in net.items():
        inner = rows(value, '    ') if np.ndim(value[0]) == 0 else '\n'.join(f'    [\n{rows(r, "      ")}\n    ],' for r in value)
        out.append(f'  {key}: [\n{inner}\n  ],')
    source = open(CLASSIFIER, encoding='utf8', newline='').read()
    line_end = '\r\n' if '\r\n' in source else '\n'
    start = source.index('\n', source.index('// FACE_MODEL_START')) + 1
    end = source.index('// FACE_MODEL_END')
    body = '\n'.join(out + ['};', '']).replace('\n', line_end)
    open(CLASSIFIER, 'w', encoding='utf8', newline='').write(source[:start] + body + source[end:])


def main():
    clips = load()
    x, y, who, known, rest, spread = samples(clips)
    actors = sorted({c['a'] for c in clips})
    np.random.RandomState(1).shuffle(actors)
    fold_of = np.array([actors.index(c['a']) % FOLDS for c in clips])
    fold = fold_of[who]
    jobs = [(x[fold != f], y[fold != f], f) for f in range(FOLDS)] + [(x, y, 7)]
    with ProcessPoolExecutor(3) as pool:
        *nets, final = pool.map(train, jobs)

    # Sharpened until "80% sure" is right 80% of the time, on the people each network did not see.
    held = np.zeros((len(x), 7))
    for f, net in enumerate(nets):
        held[fold == f] = answer(net, x[fold == f])
    z, want = held[known], y[known]
    sharpen = min(np.arange(.8, 3.01, .1), key=lambda g: -np.log(softmax(z * g)[np.arange(len(z)), want] + 1e-9).mean())
    p = softmax(z * sharpen)
    sure, ok = p.max(1), p.argmax(1) == want
    print('said -> was right:', '  '.join(f'{a:.1f}: {ok[(sure >= a) & (sure < a + .1)].mean():.2f}' for a in np.arange(.4, 1, .1)))
    total = np.zeros((len(clips), 7))
    np.add.at(total, who[known], p)
    mood = np.array([MOODS.index(c['e']) for c in clips])
    right = total.argmax(1) == mood
    print(f'{len(clips)} clips of {len(actors)} people, if it always had to name one: {100 * right.mean():.1f}% right;',
          ' '.join(f'{m} {100 * right[mood == k].mean():.0f}' for k, m in enumerate(MOODS)))

    def tidy(net):
        net = dict(net, output=net['output'] * sharpen, outputBias=net['outputBias'] * sharpen, rest=rest, restSpread=spread)
        return {k: np.round(v.astype(float), 3).tolist() for k, v in net.items()}

    json.dump(dict(folds=[tidy(n) for n in nets], foldOf={c['f']: int(f) for c, f in zip(clips, fold_of)}), open('models.json', 'w'))
    with open('replay.jsonl', 'w') as out:
        for c in clips:
            out.write(json.dumps(dict(f=c['f'], e=c['e'], actor=c['a'], t=[int(round(t)) for t in c['t']],
                                      v=np.round(c['v'], 3).tolist()), separators=(',', ':')) + '\n')
    if '--write' in sys.argv:
        embed(tidy(final))
        print('Written to expressionClassifier.js. Now run the app\'s scripts/sync-expression-classifier.js.')


if __name__ == '__main__':
    main()
