"""Runs Face Landmarker over the clips -> feat/<clip>.npz. Skips finished ones.

usage: python extract.py <folder with the .flv clips> <face_landmarker.task> [part parts]
"""
import os
import sys

import cv2
import mediapipe as mp
import numpy as np
from mediapipe.tasks import python as tasks
from mediapipe.tasks.python import vision

folder, model = sys.argv[1:3]
part, parts = (int(sys.argv[3]), int(sys.argv[4])) if len(sys.argv) > 4 else (0, 1)
model_bytes = open(model, 'rb').read()
os.makedirs('feat', exist_ok=True)

for i, line in enumerate(open('clips.txt')):
    name = line.split()[1]
    out, source = f'feat/{name}.npz', os.path.join(folder, name + '.flv')
    if i % parts != part or os.path.exists(out) or not os.path.exists(source):
        continue
    landmarker = vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(
        base_options=tasks.BaseOptions(model_asset_buffer=model_bytes),
        running_mode=vision.RunningMode.VIDEO, num_faces=1, output_face_blendshapes=True))
    video = cv2.VideoCapture(source)
    fps = video.get(cv2.CAP_PROP_FPS) or 30
    times, shapes, points, names, size, k = [], [], [], None, None, -1
    while True:
        ok, picture = video.read()
        if not ok:
            break
        k += 1
        if k % 2:  # 15 pictures a second, as in a chat
            continue
        at, size = k * 1000 / fps, picture.shape[:2]
        rgb = cv2.cvtColor(picture, cv2.COLOR_BGR2RGB)
        seen = landmarker.detect_for_video(mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb), int(at))
        if not seen.face_landmarks:
            continue
        names = [c.category_name for c in seen.face_blendshapes[0]]
        times.append(at)
        shapes.append([c.score for c in seen.face_blendshapes[0]])
        points.append([[p.x, p.y, p.z] for p in seen.face_landmarks[0]])
    landmarker.close()
    video.release()
    if times:
        np.savez_compressed(out, t=np.array(times, np.float32), b=np.array(shapes, np.float32),
                            l=np.array(points, np.float32), size=np.array(size), names=np.array(names))
        print(name, flush=True)
