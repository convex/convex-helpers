// @vitest-environment jsdom
import { cleanup, render, renderHook } from "@testing-library/react";
import { createElement, StrictMode, type ReactNode } from "react";
import { afterEach, expect, expectTypeOf, test, vi } from "vitest";
import { ConvexProvider, type ConvexReactClient } from "convex/react";
import {
  makeFunctionReference,
  type FunctionReference_future,
} from "convex/server";
import { makeUseQueryWithStatus } from "./react.js";
import { useQuery, useQueries } from "./react/cache/hooks.js";
import { ConvexQueryCacheProvider } from "./react/cache/provider.js";

afterEach(cleanup);

const query = makeFunctionReference<"query", { id: string }, string>(
  "test:query",
);
const futureQuery: FunctionReference_future<
  "query",
  "public",
  { id: string },
  string
> = query;

function setup(value: string | undefined | Error) {
  const unsubscribe = vi.fn();
  const watchQuery = vi.fn(() => ({
    localQueryResult: () => {
      if (value instanceof Error) throw value;
      return value;
    },
    onUpdate: () => unsubscribe,
    journal: () => undefined,
  }));
  const client = { watchQuery } as unknown as ConvexReactClient;
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(
      ConvexProvider,
      { client },
      createElement(ConvexQueryCacheProvider, { maxIdleEntries: 0 }, children),
    );
  return { wrapper, watchQuery, unsubscribe };
}

test.each([
  ["plain", query],
  ["future", futureQuery],
] as const)(
  "cached useQuery subscribes with a %s reference",
  (_name, reference) => {
    const { wrapper, watchQuery, unsubscribe } = setup("found");
    const { result, unmount } = renderHook(
      () => useQuery(reference, { id: "one" }),
      { wrapper },
    );
    expectTypeOf(result.current).toEqualTypeOf<string | undefined>();
    expect(result.current).toBe("found");
    expect(watchQuery).toHaveBeenCalledWith(reference, { id: "one" });
    expect(unsubscribe).not.toHaveBeenCalled();
    unmount();
    expect(unsubscribe).toHaveBeenCalled();
  },
);

test("cached useQueries composes with makeUseQueryWithStatus for future references", () => {
  const { wrapper } = setup("found");
  const useQueryWithStatus = makeUseQueryWithStatus(useQueries);
  const { result } = renderHook(
    () => useQueryWithStatus(futureQuery, { id: "one" }),
    { wrapper },
  );
  expectTypeOf(result.current.data).toEqualTypeOf<string | undefined>();
  expect(result.current).toEqual({
    status: "success",
    data: "found",
    error: undefined,
    isSuccess: true,
    isPending: false,
    isError: false,
  });
});

test.each([undefined, new Error("query failed")])(
  "cached status queries preserve pending and error results: %s",
  (value) => {
    const { wrapper } = setup(value);
    const useQueryWithStatus = makeUseQueryWithStatus(useQueries);
    const { result } = renderHook(
      () => useQueryWithStatus(futureQuery, { id: "one" }),
      { wrapper },
    );
    expect(result.current.status).toBe(
      value === undefined ? "pending" : "error",
    );
    expect(result.current.data).toBeUndefined();
    expect(result.current.error).toBe(value);
  },
);

test("skipped future references do not open cached subscriptions", () => {
  const { wrapper, watchQuery } = setup("found");
  const useQueryWithStatus = makeUseQueryWithStatus(useQueries);
  const { result } = renderHook(
    () => ({
      cached: useQuery(futureQuery, "skip"),
      status: useQueryWithStatus(futureQuery, "skip"),
    }),
    { wrapper },
  );
  expect(result.current.cached).toBeUndefined();
  expect(result.current.status.status).toBe("pending");
  expect(watchQuery).not.toHaveBeenCalled();
});

function setupTrackedClient(value: string) {
  const unsubscribes: Array<ReturnType<typeof vi.fn>> = [];
  const watchQuery = vi.fn(() => ({
    localQueryResult: () => value,
    onUpdate: () => {
      const unsub = vi.fn();
      unsubscribes.push(unsub);
      return unsub;
    },
    journal: () => undefined,
  }));
  const client = { watchQuery } as unknown as ConvexReactClient;
  return { client, watchQuery, unsubscribes };
}

test("ConvexQueryCacheProvider closes idle subscriptions and cancels timers on unmount", () => {
  vi.useFakeTimers();
  try {
    const { client, unsubscribes } = setupTrackedClient("org-data");
    function QueryConsumer({ id }: { id: string }) {
      useQuery(query, { id });
      return null;
    }

    // Mount provider with a 60s expiration and an active consumer.
    const { rerender, unmount } = render(
      createElement(
        ConvexProvider,
        { client },
        createElement(
          ConvexQueryCacheProvider,
          { expiration: 60_000 },
          createElement(QueryConsumer, { id: "org-1" }),
        ),
      ),
    );
    // Unmount child while keeping provider mounted so subscription enters idle state.
    rerender(
      createElement(
        ConvexProvider,
        { client },
        createElement(ConvexQueryCacheProvider, { expiration: 60_000 }, null),
      ),
    );
    // The child's own useQueriesCore subscription closes, while the cache's
    // subscription remains open (idle) until expiration.
    const idleUnsubs = unsubscribes.filter((u) => u.mock.calls.length === 0);
    expect(idleUnsubs).toHaveLength(1);
    const cacheUnsub = idleUnsubs[0]!;

    // Unmounting the provider must immediately close the idle subscription.
    unmount();
    expect(cacheUnsub).toHaveBeenCalledTimes(1);

    // Advancing past expiration must not double-unsubscribe.
    vi.advanceTimersByTime(60_000);
    expect(cacheUnsub).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
});

test("ConvexQueryCacheProvider closes active subscriptions immediately on key change without scheduling timers", () => {
  vi.useFakeTimers();
  try {
    const { client, unsubscribes } = setupTrackedClient("org-data");
    function QueryConsumer({ id }: { id: string }) {
      useQuery(query, { id });
      return null;
    }

    const { rerender, unmount } = render(
      createElement(
        ConvexProvider,
        { client },
        createElement(
          ConvexQueryCacheProvider,
          { key: "org-a", expiration: 60_000 },
          createElement(QueryConsumer, { id: "org-a" }),
        ),
      ),
    );
    const orgAUnsubs = [...unsubscribes];
    expect(orgAUnsubs.length).toBeGreaterThan(0);

    // Switching provider key (e.g. switching organizations) unmounts old provider.
    rerender(
      createElement(
        ConvexProvider,
        { client },
        createElement(
          ConvexQueryCacheProvider,
          { key: "org-b", expiration: 60_000 },
          createElement(QueryConsumer, { id: "org-b" }),
        ),
      ),
    );
    for (const unsub of orgAUnsubs) {
      expect(unsub).toHaveBeenCalledTimes(1);
    }

    // Advancing timers should not trigger stale eviction callbacks for org-a.
    vi.advanceTimersByTime(60_000);
    for (const unsub of orgAUnsubs) {
      expect(unsub).toHaveBeenCalledTimes(1);
    }

    unmount();
  } finally {
    vi.useRealTimers();
  }
});

test("ConvexQueryCacheProvider preserves active subscriptions under React StrictMode and cleans up on unmount", () => {
  const { client, unsubscribes } = setupTrackedClient("strict-data");
  function QueryConsumer() {
    useQuery(query, { id: "strict" });
    return null;
  }

  const { unmount } = render(
    createElement(
      StrictMode,
      null,
      createElement(
        ConvexProvider,
        { client },
        createElement(
          ConvexQueryCacheProvider,
          { expiration: 60_000 },
          createElement(QueryConsumer),
        ),
      ),
    ),
  );

  // After StrictMode's simulated unmount/remount, the remounted cache subscription is live.
  const activeUnsubs = unsubscribes.filter((u) => u.mock.calls.length === 0);
  expect(activeUnsubs.length).toBeGreaterThan(0);

  unmount();
  for (const unsub of unsubscribes) {
    expect(unsub).toHaveBeenCalledTimes(1);
  }
});
