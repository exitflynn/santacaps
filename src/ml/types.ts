export type Point = { x: number; y: number };

export interface Face {
  score: number;
  /** x1, y1, x2, y2 in source-image pixels. */
  box: [number, number, number, number];
  /** SCRFD keypoints: left eye, right eye, nose, left mouth corner, right mouth corner (image-left/right). */
  kps: Point[];
  /** 106 dense landmarks from 2d106det, if that model ran. */
  lm106?: Point[];
}
