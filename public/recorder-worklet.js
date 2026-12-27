// Runs on the audio thread: gathers microphone samples into small batches
// and hands them to the page, which encodes them to MP3.
//
// Kept in public/ as a plain file (rather than bundled) because the page's
// Content-Security-Policy only allows scripts loaded from the app itself,
// and an inlined worklet would become a blocked data: URL.
const BATCH_SIZE = 2048;

class RecorderWorklet extends AudioWorkletProcessor {
  constructor() {
    super();
    this.reset();
  }

  reset() {
    this.left = new Float32Array(BATCH_SIZE);
    this.right = new Float32Array(BATCH_SIZE);
    this.filled = 0;
  }

  process(inputs) {
    const [left, right = left] = inputs[0];
    if (!left) return true;

    for (let i = 0; i < left.length; i++) {
      this.left[this.filled] = left[i];
      this.right[this.filled] = right[i];
      this.filled++;
      if (this.filled === BATCH_SIZE) {
        this.port.postMessage({ left: this.left, right: this.right }, [
          this.left.buffer,
          this.right.buffer,
        ]);
        this.reset();
      }
    }
    return true;
  }
}

registerProcessor("recorder-worklet", RecorderWorklet);
