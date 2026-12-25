const sounds = {
  move: [[340, 0, .075]],
  capture: [[220, 0, .09], [310, .045, .07]],
  check: [[440, 0, .09], [590, .1, .12]],
  checkmate: [[520, 0, .12], [390, .14, .14], [280, .3, .2]],
};

export class SoundEffects {
  constructor(AudioContextClass) {
    this.AudioContextClass = AudioContextClass;
    this.context = null;
    this.enabled = true;
  }

  async unlock() {
    if (!this.enabled || !this.AudioContextClass) return;
    try {
      if (!this.context) this.context = new this.AudioContextClass();
      if (this.context.state === 'suspended') await this.context.resume();
    } catch (error) {
      console.warn('Unable to enable game sounds:', error);
    }
  }

  async play(kind) {
    if (!sounds[kind]) {
      console.warn(`Unknown game sound: ${kind}`);
      return;
    }
    if (!this.enabled || !this.context) return;
    try {
      if (this.context.state === 'suspended') await this.context.resume();
      if (!this.enabled) return;
      if (this.context.state !== 'running') {
        console.warn(`Game sound is unavailable while the audio context is ${this.context.state}.`);
        return;
      }
      const start = this.context.currentTime;
      for (const [frequency, offset, duration] of sounds[kind]) {
        const oscillator = this.context.createOscillator();
        const gain = this.context.createGain();
        oscillator.type = 'triangle';
        oscillator.frequency.setValueAtTime(frequency, start + offset);
        gain.gain.setValueAtTime(.0001, start + offset);
        gain.gain.exponentialRampToValueAtTime(.025, start + offset + .008);
        gain.gain.exponentialRampToValueAtTime(.0001, start + offset + duration);
        oscillator.connect(gain);
        gain.connect(this.context.destination);
        oscillator.start(start + offset);
        oscillator.stop(start + offset + duration);
      }
    } catch (error) {
      console.warn('Unable to play game sound:', error);
    }
  }
}
