import { expect, test } from "bun:test";
import { LatestThrottle } from "../src/state/latestThrottle";

class FakeScheduler {
  time = 0;
  nextId = 1;
  tasks = new Map();

  now = () => this.time;

  schedule = (delayMs, task) => {
    const id = this.nextId++;
    this.tasks.set(id, { at: this.time + delayMs, task });
    return id;
  };

  cancel = (id) => {
    this.tasks.delete(id);
  };

  advance(ms) {
    const target = this.time + ms;
    while (true) {
      const due = [...this.tasks.entries()]
        .filter(([, task]) => task.at <= target)
        .sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
      if (!due) break;
      const [id, scheduled] = due;
      this.tasks.delete(id);
      this.time = scheduled.at;
      scheduled.task();
    }
    this.time = target;
  }
}

test("rapid center-to-drag input delivers the newest sample at the trailing edge", () => {
  const scheduler = new FakeScheduler();
  const throttle = new LatestThrottle(50, scheduler);
  const delivered = [];
  const move = (stick) => throttle.schedule(() => delivered.push(stick));

  move(0);
  scheduler.advance(10);
  move(0.7);
  scheduler.advance(20);
  move(0.9);

  expect(delivered).toEqual([0]);
  scheduler.advance(19);
  expect(delivered).toEqual([0]);
  scheduler.advance(1);
  expect(delivered).toEqual([0, 0.9]);
  scheduler.advance(100);
  expect(delivered).toEqual([0, 0.9]);
});

test("cancel drops a pending drag before a neutral reset", () => {
  const scheduler = new FakeScheduler();
  const throttle = new LatestThrottle(50, scheduler);
  const delivered = [];
  const move = (stick) => throttle.schedule(() => delivered.push(stick));

  move(0);
  scheduler.advance(10);
  move(1);

  throttle.cancel();
  delivered.push(0);
  scheduler.advance(100);

  expect(delivered).toEqual([0, 0]);
});
