/**
 * The four files behind `seed:dcrs -- --content` that the central API and the student API
 * share are verbatim twins (scripts/lib/dcrs-content-plan.js, -apply.js, -cli.js, and the plan's spec
 * src/db/dcrs-content-plan.spec.ts): a change to one without the other leaves the two databases seeded
 * differently, or one of them tested against rules the other does not have. Each repo pins the same
 * hashes. Change a twin, copy it to the other repo, and update the hash here in both (the hashes are
 * of the files as written, so this file is not one of them). The converter and parser are central only.
 */
import { createHash } from "crypto";
import * as fs from "fs";
import * as path from "path";

const TWINS: Record<string, string> = {
  "dcrs-content-plan.js": "0b44bdd81df6bde1b79e3717d62c38d1d473035a9d5239f4d59520ff3c67ea0a",
  "dcrs-content-apply.js": "c8490cfe80b57b0928cdb1af23bb46f4703f3364bac2855c0ee9a9d09e4772cd",
  "dcrs-content-cli.js": "8b49d6e9d2d66d7753811aad4377b532000c37f6b4d11959ec93825693301661",
};
// The plan's spec is a twin too: it runs the same plan against the same rules in each repo.
const SPEC_TWINS: Record<string, string> = {
  "dcrs-content-plan.spec.ts": "143f801f65863cf7990b1e4c84b3fae612bcf375ae2a9d5b58fa1082168380cf",
};

describe("the files shared with the other API", () => {
  for (const [file, hash] of Object.entries(TWINS)) {
    it(`scripts/lib/${file} is the twin both repos pin`, () => {
      const text = fs.readFileSync(path.join(__dirname, "..", "..", "scripts", "lib", file));
      expect(createHash("sha256").update(text).digest("hex")).toBe(hash);
    });
  }
  for (const [file, hash] of Object.entries(SPEC_TWINS)) {
    it(`src/db/${file} is the twin both repos pin`, () => {
      const text = fs.readFileSync(path.join(__dirname, file));
      expect(createHash("sha256").update(text).digest("hex")).toBe(hash);
    });
  }
});
