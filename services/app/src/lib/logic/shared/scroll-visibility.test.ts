import { expect, it } from "vitest";

import { createScrollVisibility } from "./scroll-visibility.svelte";

it("hides at the threshold and reappears when scrolling up, even far from the top", () => {
  const header = createScrollVisibility();
  expect(header.hidden).toBe(false);
  header.update(49);
  expect(header.hidden).toBe(false);
  header.update(50);
  expect(header.hidden).toBe(true);
  header.update(5000);
  expect(header.hidden).toBe(true);
  header.update(100);
  expect(header.hidden).toBe(false);
});

it("keeps the header visible while scrolling down near the top", () => {
  const header = createScrollVisibility({ threshold: 100 });
  header.update(120);
  expect(header.hidden).toBe(true);
  header.update(0);
  header.update(80);
  expect(header.hidden).toBe(false);
});

it("keeps a revealed header visible through small scroll corrections", () => {
  const header = createScrollVisibility({ hideDistance: 100 });
  header.update(640);
  expect(header.hidden).toBe(true);
  header.update(620);
  header.update(646);
  expect(header.hidden).toBe(false);
  header.update(720);
  expect(header.hidden).toBe(true);
});
