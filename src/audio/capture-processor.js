// AudioWorklet that forwards raw microphone samples (first channel) to the page
// in blocks of BLOCK_SIZE, so the page receives every sample with no gaps.
const BLOCK_SIZE = 2048;

class CaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.block = new Float32Array(BLOCK_SIZE);
    this.filled = 0;
  }

  process(inputs) {
    const channel = inputs[0][0];
    // No input is connected yet (or the source ended): nothing to forward this quantum.
    if (channel === undefined) return true;
    let read = 0;
    while (read < channel.length) {
      const count = Math.min(channel.length - read, BLOCK_SIZE - this.filled);
      this.block.set(channel.subarray(read, read + count), this.filled);
      this.filled += count;
      read += count;
      if (this.filled === BLOCK_SIZE) {
        this.port.postMessage(this.block, [this.block.buffer]);
        this.block = new Float32Array(BLOCK_SIZE);
        this.filled = 0;
      }
    }
    return true;
  }
}

registerProcessor("capture-processor", CaptureProcessor);
