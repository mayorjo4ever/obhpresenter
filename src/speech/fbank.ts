/**
 * Turns 16 kHz sound into the log-mel features the speech model was trained
 * on: Kaldi's "fbank" with 80 bands, 25 ms windows every 10 ms, no dither and
 * no edge snipping. The numbers have to match Kaldi's, so don't tune them.
 */
export const SAMPLE_RATE = 16000;
export const FEATURE_BANDS = 80;

const FRAME_LENGTH = 400;
const FRAME_SHIFT = 160;
const FFT_SIZE = 512;
const LOW_HZ = 20;
const HIGH_HZ = SAMPLE_RATE / 2 - 400;
const PREEMPHASIS = 0.97;
const EPSILON = 1.1920928955078125e-7;

const WINDOW = Float64Array.from({ length: FRAME_LENGTH }, (_, i) =>
  Math.pow(0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (FRAME_LENGTH - 1)), 0.85)
);

const mel = (hz: number) => 1127 * Math.log(1 + hz / 700);

/** For each band, the weight of every FFT bin, starting at `first` */
const BANDS = Array.from({ length: FEATURE_BANDS }, (_, band) => {
  const step = (mel(HIGH_HZ) - mel(LOW_HZ)) / (FEATURE_BANDS + 1);
  const left = mel(LOW_HZ) + band * step;
  const weights: number[] = [];
  let first = -1;
  for (let bin = 0; bin < FFT_SIZE / 2; bin++) {
    const m = mel((bin * SAMPLE_RATE) / FFT_SIZE);
    if (m <= left || m >= left + 2 * step) continue;
    if (first < 0) first = bin;
    weights.push(m <= left + step ? (m - left) / step : (left + 2 * step - m) / step);
  }
  return { first, weights };
});

/** In-place radix-2 FFT. */
function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let size = 2; size <= n; size *= 2) {
    const half = size / 2;
    for (let k = 0; k < half; k++) {
      const wr = Math.cos((-2 * Math.PI * k) / size);
      const wi = Math.sin((-2 * Math.PI * k) / size);
      for (let a = k; a < n; a += size) {
        const b = a + half;
        const xr = re[b] * wr - im[b] * wi;
        const xi = re[b] * wi + im[b] * wr;
        re[b] = re[a] - xr;
        im[b] = im[a] - xi;
        re[a] += xr;
        im[a] += xi;
      }
    }
  }
}

/** Returns the features frame after frame, FEATURE_BANDS numbers each. */
export function computeFeatures(samples: Float32Array): Float32Array {
  const frames = Math.floor((samples.length + FRAME_SHIFT / 2) / FRAME_SHIFT);
  const features = new Float32Array(frames * FEATURE_BANDS);
  const frame = new Float64Array(FRAME_LENGTH);

  for (let t = 0; t < frames; t++) {
    const start = t * FRAME_SHIFT + FRAME_SHIFT / 2 - FRAME_LENGTH / 2;
    let mean = 0;
    for (let i = 0; i < FRAME_LENGTH; i++) {
      // Past either end, the sound is mirrored.
      let at = start + i;
      while (at < 0 || at >= samples.length) {
        at = at < 0 ? -at - 1 : 2 * samples.length - 1 - at;
      }
      frame[i] = samples[at];
      mean += frame[i];
    }
    mean /= FRAME_LENGTH;
    for (let i = 0; i < FRAME_LENGTH; i++) frame[i] -= mean;

    const re = new Float64Array(FFT_SIZE);
    const im = new Float64Array(FFT_SIZE);
    for (let i = 0; i < FRAME_LENGTH; i++) {
      re[i] = (frame[i] - PREEMPHASIS * frame[Math.max(0, i - 1)]) * WINDOW[i];
    }
    fft(re, im);

    BANDS.forEach(({ first, weights }, band) => {
      let energy = 0;
      weights.forEach((weight, i) => {
        const bin = first + i;
        energy += weight * (re[bin] * re[bin] + im[bin] * im[bin]);
      });
      features[t * FEATURE_BANDS + band] = Math.log(Math.max(energy, EPSILON));
    });
  }
  return features;
}
