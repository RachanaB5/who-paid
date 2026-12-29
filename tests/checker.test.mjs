// The checker has to hold even when the model lies.
import test from "node:test";
import assert from "node:assert/strict";
import { makeFest } from "../data/make-fests.mjs";
import { attack } from "./helpers.mjs";
for (const name of ["practice", "unseen", "big"]) test(`${name}: an agent that tries every match gets no false one in`, () => {
  for (let i = 0; i < (name === "big" ? 1 : 5); i++) assert.deepEqual(attack(makeFest(name, 7000 + i * 13), i).wrong, []);
});
