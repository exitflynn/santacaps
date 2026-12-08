// Turns a detected face into a hat pose. Pure geometry, no model of the hat itself:
// the hat asset says where its brim is, and this says where the brim should go.
import type { Face, Point } from './ml/types';

export interface HatPose {
  /** Where the hat's anchor (brim centre) goes, in source-image pixels. */
  x: number;
  y: number;
  /** Radians, clockwise (canvas convention). */
  rotation: number;
  /** Brim width in source-image pixels. */
  width: number;
}

export interface PlacementTuning {
  /** Brim width relative to the face's width. */
  sizeRatio: number;
  /** How far above the eye line the brim sits, relative to the eye-to-chin distance. */
  liftRatio: number;
  /** Jaunty tilt in degrees, towards the side the cap flops to. 0 sits it straight. */
  tiltDeg: number;
}

export const DEFAULT_TUNING: PlacementTuning = { sizeRatio: 1.45, liftRatio: 0.6, tiltDeg: 12 };

export interface FaceFrame {
  eyeCenter: Point;
  /** Unit vector from the image-left eye to the image-right eye. */
  right: Point;
  /** Unit vector pointing to the top of the head. */
  up: Point;
  faceWidth: number;
  eyeToChin: number;
  /** Nose offset along `right`, as a fraction of the eye distance: rough yaw. */
  yaw: number;
}

const sub = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;
const mid = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

export function faceFrame(face: Face): FaceFrame {
  const [leftEye, rightEye, nose, mouthL, mouthR] = face.kps;
  const eyeCenter = mid(leftEye, rightEye);
  const eyeVec = sub(rightEye, leftEye);
  const eyeDist = Math.hypot(eyeVec.x, eyeVec.y) || 1;
  const right = { x: eyeVec.x / eyeDist, y: eyeVec.y / eyeDist };
  // Rotate `right` by -90° (y points down on screen) to get "up".
  const up = { x: right.y, y: -right.x };

  let faceWidth: number;
  let eyeToChin: number;
  if (face.lm106?.length) {
    // Measure the face in its own frame, so tilt doesn't distort width/height.
    const across = face.lm106.map((p) => dot(sub(p, eyeCenter), right));
    const down = face.lm106.map((p) => -dot(sub(p, eyeCenter), up));
    faceWidth = Math.max(...across) - Math.min(...across);
    eyeToChin = Math.max(...down);
  } else {
    // Fallback from the 5 keypoints, using typical face proportions.
    const eyeToMouth = -dot(sub(mid(mouthL, mouthR), eyeCenter), up);
    faceWidth = eyeDist * 2.1;
    eyeToChin = eyeToMouth * 1.6;
  }

  const yaw = dot(sub(nose, eyeCenter), right) / eyeDist;
  return { eyeCenter, right, up, faceWidth, eyeToChin, yaw };
}

/**
 * `lean` is the side the cap's tip hangs on as drawn (+1 right, -1 left, after any flip).
 * The tilt leans the cap that way, which is what makes it look jaunty rather than stiff.
 */
export function placeHat(face: Face, tuning: PlacementTuning = DEFAULT_TUNING, lean: 1 | -1 = 1): HatPose {
  const f = faceFrame(face);
  const width = f.faceWidth * tuning.sizeRatio;
  const lift = f.eyeToChin * tuning.liftRatio;
  const tilt = (lean * tuning.tiltDeg * Math.PI) / 180;
  // When the head turns, the skull's centre sits on the opposite side of the nose.
  // A tilted cap also slides a little towards its low side, so it hugs the head.
  const sideShift = -f.yaw * f.faceWidth * 0.25 + Math.sin(tilt) * width * 0.12;
  return {
    x: f.eyeCenter.x + f.up.x * lift + f.right.x * sideShift,
    y: f.eyeCenter.y + f.up.y * lift + f.right.y * sideShift,
    rotation: Math.atan2(f.right.y, f.right.x) + tilt,
    width,
  };
}

/** Rough head-top point, only used by the debug overlay. */
export function headTop(face: Face): Point {
  const f = faceFrame(face);
  return { x: f.eyeCenter.x + f.up.x * f.eyeToChin, y: f.eyeCenter.y + f.up.y * f.eyeToChin };
}
