"""The face area for touch steering: her face from the jawline up into her eyes under the visor,
on frame 0 of the stacked hero file, written as assets/video/gaze-final/rig/face-area.png
(2400 x 1080, white, the area as alpha; the same form as the rig's painted masks).

One outline (a convex hull) around the visor glass, her face under it (the mattes pane's blue and
green) and every painted rig area, so the gaps between the parts count too, trimmed to her
silhouette (the mattes pane's red) and feathered a little. (Her skin can't be found by color: the
lower face is lit cool and gray.)

To shape it by hand instead, paint references/face-area-paint.png like the other rig paintings
(tools/rig-watch.mjs converts it). Rerun tools/rig-track.py afterwards so it follows her through
the breathe.

Run with the depth tools' Python (OpenCV), from main/root:
  ../../depth/.venv/Scripts/python.exe tools/face-area.py
"""

from pathlib import Path

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
STACK = ROOT / 'assets/video/gaze-final/gaze-stack-1600.mp4'
RIG = ROOT / 'assets/video/gaze-final/rig'
OUT = RIG / 'face-area.png'


def main():
    cap = cv2.VideoCapture(str(STACK))
    ok, frame = cap.read()
    cap.release()
    if not ok:
        raise SystemExit('could not read the stacked file')
    color = frame[:720, :1600]
    mattes = frame[:720, 1600:3200]
    subject = mattes[:, :, 2] > 128  # red (BGR)
    glass = mattes[:, :, 0] > 128  # blue
    face_under_glass = mattes[:, :, 1] > 128  # green
    # The pieces of her face: the visor glass and her face under it, and every painted rig area.
    pieces = (glass | face_under_glass).astype(np.uint8) * 255
    for name in ('nose', 'upper-lip', 'lower-lip', 'cheek', 'jaw'):
        mask = cv2.imread(str(RIG / f'{name}.png'), cv2.IMREAD_UNCHANGED)
        if mask is not None and mask.shape[2] == 4:
            alpha = cv2.resize(mask[:, :, 3], (1600, 720), interpolation=cv2.INTER_AREA)
            pieces[alpha > 40] = 255
    # One outline around them all (the gaps between the parts included), trimmed to her silhouette.
    points = cv2.findNonZero(pieces)
    hull = cv2.convexHull(points)
    area = np.zeros_like(pieces)
    cv2.fillConvexPoly(area, hull, 255)
    area[~subject] = 0
    area = cv2.morphologyEx(area, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9)))
    area = cv2.GaussianBlur(area, (0, 0), 3)
    big = cv2.resize(area, (2400, 1080), interpolation=cv2.INTER_LINEAR)
    out = np.dstack([np.full_like(big, 255)] * 3 + [big])
    cv2.imwrite(str(OUT), out)
    check = color.copy()
    tint = check.copy()
    tint[area > 128] = (0, 255, 0)
    cv2.imwrite(str(OUT.with_name('face-area-check.png')), cv2.addWeighted(check, 0.6, tint, 0.4, 0))
    print(f'wrote {OUT.relative_to(ROOT)} ({int((area > 128).sum())} px at 1600 x 720)')


if __name__ == '__main__':
    main()
