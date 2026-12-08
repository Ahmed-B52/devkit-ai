import { expect, it } from "vitest";
import { LIMITS, uniqueIdent } from "../shared/text";

it("reserves room for the full suffix on long identifiers", () => {
  const base = "A".repeat(80);
  const used = new Set<string>();
  const names = Array.from({ length: 10 }, () => uniqueIdent(base, "Schema", used));

  expect(names[0]).toBe(base);
  expect(names[1]).toBe(`${"A".repeat(78)}_2`);
  expect(names[9]).toBe(`${"A".repeat(77)}_10`);
  expect(used.size).toBe(names.length);
  expect(names.every((name) => name.length === 80)).toBe(true);
});

it("allows collisions up to the contract limit and throws on exhaustion", () => {
  const used = new Set<string>();
  const limit = Math.max(LIMITS.schemas, LIMITS.operations);
  for (let i = 0; i < limit; i += 1) uniqueIdent("Item", "Schema", used);

  expect(used.has(`Item_${limit}`)).toBe(true);
  expect(() => uniqueIdent("Item", "Schema", used)).toThrow(/too many names collide/i);
  expect(used.size).toBe(limit);
});
