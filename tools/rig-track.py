"""Face rig tracking: follows each painted rig mask over the first frames of the stacked hero file,
so the masks stay on her skin while the menu's breathe sequence plays (frames 0 to LAST).

For each part in assets/video/gaze-final/rig/ (nose, upper-lip, lower-lip, cheek, jaw) it finds
texture inside the mask on frame 0, follows it to every later frame (pyramidal Lucas-Kanade from
frame 0, started from the previous frame's result, kept only where tracking back lands home),
and fits a move, turn and uniform scale (RANSAC). The mouth corner follows both lips.

Writes assets/video/gaze-final/rig/track.json:
  { "fps": 30, "frames": LAST + 1,
    "parts": { "<file>": [[dx, dy, turn, scale], ...one per frame] },
    "corner": [[dx, dy], ...] }
dx, dy move the mask's centre in shares of the picture's width and height (down +), turn is
degrees clockwise on screen, scale multiplies its size; frame 0 is [0, 0, 0, 1]. hero-glitch.js
adds them to each part's own Mask X, Y, Rotate and Scale.

Run with the depth tools' Python (it has OpenCV), from main/root:
  ../../depth/.venv/Scripts/python.exe tools/rig-track.py
Then check the overlay it writes beside track.json (track-check.png: frames 0, 11 and LAST).
"""

import json
import math
from pathlib import Path

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
STACK = ROOT / 'assets/video/gaze-final/gaze-stack-1600.mp4'
RIG = ROOT / 'assets/video/gaze-final/rig'
PARTS = ['nose', 'upper-lip', 'lower-lip', 'cheek', 'jaw', 'face-area', 'light-block']  # face-area: touch steering's trigger (tools/face-area.py)
import sys
# Frames tracked: the breathe's 22 by default. The lights' keep-off (lightAvoidFade in
# hero-glitch.js) eases out over the frames after it, so the lip masks are followed further:
# run with a larger number (e.g. 60) to cover that fade. The rig itself still stops at rigFrames.
LAST = int(sys.argv[1]) if len(sys.argv) > 1 else 22
PANE = (1600, 720)  # the color pane, top left of the 2 x 2 stack
CORNER = (0.325, 0.472)  # rigCornerX, rigCornerY in hero-glitch.js


def frames():
    cap = cv2.VideoCapture(str(STACK))
    out = []
    while len(out) <= LAST:
        ok, frame = cap.read()
        if not ok:
            break
        out.append(frame[: PANE[1], : PANE[0]])
    cap.release()
    if len(out) <= LAST:
        raise SystemExit(f'only {len(out)} frames read from {STACK.name}')
    return out


def mask_of(name):
    image = cv2.imread(str(RIG / f'{name}.png'), cv2.IMREAD_UNCHANGED)
    if image is None or image.shape[2] < 4:
        return None
    alpha = cv2.resize(image[:, :, 3], PANE, interpolation=cv2.INTER_AREA).astype(np.float32) / 255
    return alpha


def track(gray, region):
    """Points inside region on frame 0, followed to every frame: a list of (p0, pt) pairs."""
    pts = cv2.goodFeaturesToTrack(gray[0], maxCorners=400, qualityLevel=0.003, minDistance=5,
                                  mask=region, blockSize=7)
    if pts is None or len(pts) < 6:
        return None
    lk = dict(winSize=(31, 31), maxLevel=4,
              criteria=(cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 40, 0.01))
    p0 = pts.astype(np.float32)
    guess = p0.copy()
    result = [(p0[:, 0], p0[:, 0], np.ones(len(p0), bool))]
    for t in range(1, LAST + 1):
        pt, st, _ = cv2.calcOpticalFlowPyrLK(gray[0], gray[t], p0, guess.copy(),
                                             flags=cv2.OPTFLOW_USE_INITIAL_FLOW, **lk)
        back, st2, _ = cv2.calcOpticalFlowPyrLK(gray[t], gray[0], pt, p0.copy(),
                                                flags=cv2.OPTFLOW_USE_INITIAL_FLOW, **lk)
        good = (st[:, 0] == 1) & (st2[:, 0] == 1) & (np.linalg.norm(back - p0, axis=2)[:, 0] < 0.6)
        result.append((p0[:, 0], pt[:, 0], good))
        guess = np.where(good[:, None, None], pt, guess)
    return result


def fit(p0, pt):
    m, inliers = cv2.estimateAffinePartial2D(p0, pt, method=cv2.RANSAC, ransacReprojThreshold=1.0,
                                             maxIters=4000, confidence=0.999)
    return m


def main():
    video = frames()
    gray = [cv2.cvtColor(f, cv2.COLOR_BGR2GRAY) for f in video]
    # Bring out the skin's fine texture: the frames are smooth, so equalize locally.
    clahe = cv2.createCLAHE(clipLimit=3.0, tileGridSize=(16, 16))
    gray = [clahe.apply(g) for g in gray]
    w, h = PANE
    parts = {}
    lips = []
    for name in PARTS:
        alpha = mask_of(name)
        if alpha is None:
            print(f'{name}: no mask, skipped')
            continue
        # Track a little beyond the painted area (nearby skin moves with it, and gives texture).
        region = cv2.dilate((alpha > 0.15).astype(np.uint8) * 255, np.ones((25, 25), np.uint8))
        tracks = track(gray, region)
        if tracks is None:
            print(f'{name}: too little texture to track, skipped')
            continue
        total = alpha.sum()
        ys, xs = np.mgrid[0:h, 0:w]
        centre = np.array([(alpha * xs).sum() / total, (alpha * ys).sum() / total], np.float32)
        rows = []
        used = []
        for t, (p0, pt, good) in enumerate(tracks):
            if t == 0:
                rows.append([0.0, 0.0, 0.0, 1.0])
                continue
            m = fit(p0[good], pt[good]) if good.sum() >= 6 else None
            if m is None:
                rows.append(rows[-1])
                continue
            moved = m[:, :2] @ centre + m[:, 2]
            scale = math.hypot(m[0, 0], m[1, 0])
            turn = math.degrees(math.atan2(m[1, 0], m[0, 0]))
            rows.append([float((moved[0] - centre[0]) / w), float((moved[1] - centre[1]) / h), turn, scale])
            used.append(int(good.sum()))
            if name in ('upper-lip', 'lower-lip'):
                lips.append((t, m))
        parts[name] = [[round(v, 6) for v in r] for r in rows]
        end = rows[-1]
        print(f'{name}: {len(tracks[0][0])} points, {min(used) if used else 0} kept at worst; '
              f'frame {LAST}: {end[0] * w * 1.5:+.1f}, {end[1] * h * 1.5:+.1f} px at 2400, '
              f'turn {end[2]:+.2f} deg, scale {end[3]:.4f}')
    # The mouth corner: where both lips' fits carry it, averaged.
    corner = [[0.0, 0.0]]
    point = np.array([CORNER[0] * w, CORNER[1] * h], np.float32)
    for t in range(1, LAST + 1):
        moves = [m[:, :2] @ point + m[:, 2] - point for (tt, m) in lips if tt == t]
        d = np.mean(moves, axis=0) if moves else np.zeros(2)
        corner.append([round(float(d[0] / w), 6), round(float(d[1] / h), 6)])
    out = RIG / 'track.json'
    out.write_text(json.dumps({'fps': 30, 'frames': LAST + 1, 'parts': parts, 'corner': corner}, indent=1))
    print(f'wrote {out.relative_to(ROOT)}')

    # Check: each tracked mask's outline over frames 0, 11 and LAST.
    tiles = []
    colours = [(80, 80, 255), (80, 255, 255), (255, 200, 80), (80, 255, 80), (255, 80, 255)]
    for t in sorted({0, 22, LAST // 2, LAST}):
        img = video[t].copy()
        for k, name in enumerate(parts):
            alpha = mask_of(name)
            total = alpha.sum()
            ys, xs = np.mgrid[0:h, 0:w]
            c = ((alpha * xs).sum() / total, (alpha * ys).sum() / total)
            dx, dy, turn, scale = parts[name][t]
            m = cv2.getRotationMatrix2D(c, -turn, scale)
            m[0, 2] += dx * w
            m[1, 2] += dy * h
            moved = cv2.warpAffine(alpha, m, (w, h))
            edges, _ = cv2.findContours((moved > 0.5).astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
            cv2.drawContours(img, edges, -1, colours[k % len(colours)], 2)
        cv2.putText(img, f'frame {t}', (20, 40), cv2.FONT_HERSHEY_SIMPLEX, 1.2, (255, 255, 255), 2)
        tiles.append(img)
    cv2.imwrite(str(RIG / 'track-check.png'), np.vstack(tiles))


if __name__ == '__main__':
    main()
