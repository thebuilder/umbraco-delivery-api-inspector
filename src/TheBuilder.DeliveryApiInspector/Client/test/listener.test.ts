import { expect, it } from "vitest";
import { listener } from "../src/listener.js";

it("stops listening once the context is taken away, as when the tab closes", () => {
  const context = new EventTarget();
  let reloads = 0;
  const reloadOn = listener(["saved"], () => reloads++);

  reloadOn(context);
  context.dispatchEvent(new Event("saved"));
  expect(reloads).toBe(1);

  reloadOn(undefined);
  context.dispatchEvent(new Event("saved"));
  expect(reloads).toBe(1);
});

it("reloads once per event when the same context is handed over again", () => {
  const context = new EventTarget();
  let reloads = 0;
  const reloadOn = listener(["saved"], () => reloads++);

  reloadOn(context);
  reloadOn(context);
  context.dispatchEvent(new Event("saved"));
  expect(reloads).toBe(1);
});
