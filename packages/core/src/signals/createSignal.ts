import {
  InterpolationFunction,
  deepLerp,
} from '../tweening/interpolationFunctions.js';
import { SignalContext, SimpleSignal } from './SignalContext.js';
import { SignalValue } from './types.js';

export function createSignal<TValue, TOwner = void>(
  initial?: SignalValue<TValue>,
  interpolation: InterpolationFunction<TValue> = deepLerp,
  owner?: TOwner,
): SimpleSignal<TValue, TOwner> {
  return new SignalContext<TValue, TValue, TOwner>(
    initial,
    interpolation,
    owner,
  ).toSignal();
}
