import { Segment } from './Segment.js';

export interface CurveProfile {
  arcLength: number;
  segments: Segment[];
  minSin: number;
}
