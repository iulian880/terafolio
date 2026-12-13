export function createHlc(deviceId: string, nowMs: () => number = Date.now) {
  let ms = 0,
    count = 0;
  return {
    tick() {
      const now = nowMs();
      if (now > ms) {
        ms = now;
        count = 0;
      } else if (++count > 99999) {
        ms++;
        count = 0;
      }
      return String(ms).padStart(15, '0') + '-' + String(count).padStart(5, '0') + '-' + deviceId;
    },
    observe(remote: string) {
      if (!/^\d{15}-\d{5}-/.test(remote)) return;
      const time = Number(remote.slice(0, 15)),
        counter = Number(remote.slice(16, 21));
      if (time > ms) {
        ms = time;
        count = counter;
      } else if (time === ms) count = Math.max(count, counter);
    },
  };
}
export type Hlc = ReturnType<typeof createHlc>;
