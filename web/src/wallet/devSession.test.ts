import { beforeEach, describe, expect, it } from "vitest";
import { isDevSignedIn, setDevSignedIn } from "./devSession";

beforeEach(() => localStorage.clear());

describe("dev wallet session", () => {
  it("is signed out on a first visit", () => {
    expect(isDevSignedIn()).toBe(false);
  });

  it("remembers a sign-in and a sign-out", () => {
    setDevSignedIn(true);
    expect(isDevSignedIn()).toBe(true);
    setDevSignedIn(false);
    expect(isDevSignedIn()).toBe(false);
  });
});
