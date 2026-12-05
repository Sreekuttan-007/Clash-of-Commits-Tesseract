import { afterEach, describe, expect, it, vi } from "vitest";
import { resetDemo, simulateWebhook } from "./relayer";

afterEach(() => vi.unstubAllGlobals());

const serve = (status: number) => {
  const fetchMock = vi.fn((_url: string, _init?: RequestInit) => Promise.resolve(new Response("{}", { status })));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
};

describe("relayer demo calls", () => {
  it("sends a simulated webhook for lib-a", async () => {
    const fetchMock = serve(200);
    await simulateWebhook("http://relayer.test", "advisory");
    expect(fetchMock).toHaveBeenCalledWith(
      "http://relayer.test/dev/simulate",
      expect.objectContaining({ method: "POST" }),
    );
    expect(JSON.parse(fetchMock.mock.calls[0]![1]!.body as string)).toEqual({ kind: "advisory", repo: "acme/lib-a" });
  });

  it("explains a relayer that is not in demo mode", async () => {
    serve(404);
    await expect(simulateWebhook("http://relayer.test", "release")).rejects.toThrow(/DEMO_MODE/);
  });

  it("resets the demo, and reports a chain that cannot be reset", async () => {
    serve(200);
    await expect(resetDemo("http://relayer.test")).resolves.toBeUndefined();
    serve(501);
    await expect(resetDemo("http://relayer.test")).rejects.toThrow(/501/);
  });
});
