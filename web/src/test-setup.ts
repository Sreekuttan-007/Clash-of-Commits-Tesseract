import "@testing-library/jest-dom/vitest";

// jsdom has no layout engine. React Flow observes element sizes; a no-op observer lets it mount.
class ResizeObserverStub {
  observe(): void {
    // nothing to observe without layout
  }
  unobserve(): void {
    // nothing was observed
  }
  disconnect(): void {
    // nothing to release
  }
}
globalThis.ResizeObserver ??= ResizeObserverStub;
