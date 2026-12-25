import test from 'node:test';
import assert from 'node:assert/strict';
import { SoundEffects } from '../src/sound.js';

class FakeAudioContext {
  constructor() {
    this.state = 'suspended';
    this.currentTime = 0;
    this.destination = {};
    this.played = [];
  }

  async resume() { this.state = 'running'; }

  createOscillator() {
    const note = { frequency: { setValueAtTime(value) { note.pitch = value; } }, connect() {}, start() {}, stop() {} };
    this.played.push(note);
    return note;
  }

  createGain() {
    return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} };
  }
}

test('sounds require unlocking and respect mute', async () => {
  const sound = new SoundEffects(FakeAudioContext);
  await sound.play('move');
  assert.equal(sound.context, null);
  await sound.unlock();
  await sound.play('move');
  assert.equal(sound.context.played.length, 1);
  await sound.play('capture');
  assert.ok(sound.context.played.length > 1);
  const count = sound.context.played.length;
  sound.enabled = false;
  await sound.play('checkmate');
  assert.equal(sound.context.played.length, count);
});
