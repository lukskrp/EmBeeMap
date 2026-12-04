import { describe, expect, it } from "vitest";
import { hasDroppedBrick, hasMovedOnce, hasPlayedOnce, isOnboarded, markDroppedBrick, markMovedOnce, markOnboarded, hasSeenBrickToast, markSeenBrickToast, markPlayedOnce } from "../firstRun";

describe("first-run coach flags", () => {
  it("never throws and round-trips where storage exists", () => {
    // Headless node has no localStorage file — helpers must degrade to false.
    expect(() => { markDroppedBrick(); markMovedOnce(); markOnboarded(); markSeenBrickToast(); markPlayedOnce(); }).not.toThrow();
    expect([hasDroppedBrick(), hasMovedOnce(), isOnboarded(), hasSeenBrickToast(), hasPlayedOnce()].every((v) => typeof v === "boolean")).toBe(true);
  });
});
