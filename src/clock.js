export const DEFAULT_TIME_CONTROL = { initialMs: 300000, incrementMs: 0 };

export function validateTimeControl(value) {
  if (!value || !Number.isSafeInteger(value.initialMs) || value.initialMs <= 0 ||
      !Number.isSafeInteger(value.incrementMs) || value.incrementMs < 0 ||
      value.initialMs + value.incrementMs > Number.MAX_SAFE_INTEGER) {
    throw new Error('Enter a positive duration and a non-negative increment within the safe numeric range.');
  }
  return { initialMs: value.initialMs, incrementMs: value.incrementMs };
}

export class ChessClock {
  constructor(control = DEFAULT_TIME_CONTROL) {
    this.control = validateTimeControl(control);
    this.reset();
  }

  reset() {
    this.remaining = { w: this.control.initialMs, b: this.control.initialMs };
    this.started = false;
    this.running = null;
    this.updatedAt = null;
    this.flagged = null;
  }

  settle(now = Date.now()) {
    if (this.running && !this.flagged) {
      const color = this.running;
      this.remaining[color] = Math.max(0, this.remaining[color] - Math.max(0, now - this.updatedAt));
      this.updatedAt = now;
      if (this.remaining[color] === 0) {
        this.flagged = color;
        this.running = null;
        this.updatedAt = null;
      }
    }
    return this.flagged;
  }

  pause(now = Date.now()) {
    this.settle(now);
    this.running = null;
    this.updatedAt = null;
  }

  resume(color, now = Date.now()) {
    if (this.started && !this.flagged) {
      this.running = color;
      this.updatedAt = now;
    }
  }

  move(color, next, gameOver, now = Date.now()) {
    this.settle(now);
    if (this.flagged) return false;
    this.remaining[color] = Math.min(Number.MAX_SAFE_INTEGER, this.remaining[color] + this.control.incrementMs);
    this.started = true;
    this.running = gameOver ? null : next;
    this.updatedAt = this.running ? now : null;
    return true;
  }

  snapshot(now = Date.now()) {
    this.settle(now);
    return {
      control: this.control, remaining: { ...this.remaining }, started: this.started,
      running: this.running, flagged: this.flagged, serverTime: now,
    };
  }
}

export function formatClock(ms) {
  const seconds = Math.ceil(Math.max(0, ms) / 1000);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % (hours ? 60 : Number.MAX_SAFE_INTEGER);
  const rest = seconds % 60;
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}` : `${minutes}:${String(rest).padStart(2, '0')}`;
}
