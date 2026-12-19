"""Which CREMA-D clips to use -> clips.txt ("N 1001_DFA_NEU_XX" lines).

usage: python pick_clips.py <CREMA-D>/processedResults/tabulatedVotes.csv

Only clips whose mood people could tell from the face alone: at least 6 raters
saw the picture without sound and at least 80% of them chose what the actor
played. Every actor needs a neutral clip, as their resting face.
"""
import collections
import csv
import random
import sys

rows = [r for r in csv.DictReader(open(sys.argv[1])) if r[''].startswith('2') and len(r['']) == 6]
MOOD = {'ANG': 'A', 'DIS': 'D', 'FEA': 'F', 'HAP': 'H', 'NEU': 'N', 'SAD': 'S'}
PER_ACTOR = {'A': 3, 'D': 3, 'F': 4, 'H': 1, 'N': 2, 'S': 4}

clear = collections.defaultdict(list)
for r in rows:
    mood = MOOD[r['fileName'].split('_')[2]]
    if r['emoVote'] == mood and float(r['agreement']) >= 0.8 and int(r['numResponses']) >= 6:
        clear[mood].append(r['fileName'])

random.seed(7)
picked = []
for mood, names in clear.items():
    by_actor = collections.defaultdict(list)
    for name in names:
        by_actor[name[:4]].append(name)
    for mine in by_actor.values():
        random.shuffle(mine)
        picked += [(mood, name) for name in mine[:PER_ACTOR[mood]]]

missing = {r['fileName'][:4] for r in rows} - {name[:4] for mood, name in picked if mood == 'N'}
for actor in sorted(missing):
    neutral = [r for r in rows if r['fileName'].startswith(actor) and '_NEU_' in r['fileName']]
    neutral.sort(key=lambda r: -int(r['N']) / int(r['numResponses']))
    if neutral:
        picked.append(('N', neutral[0]['fileName']))

open('clips.txt', 'w').write('\n'.join(f'{mood} {name}' for mood, name in picked))
print(len(picked), dict(collections.Counter(mood for mood, _ in picked)))
