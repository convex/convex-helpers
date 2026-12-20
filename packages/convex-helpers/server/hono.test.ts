import { describe, expect, test } from "vitest";
import type { GenericActionCtx } from "convex/server";
import type { HonoWithConvex } from "convex-helpers/server/hono";
import { Hono, HttpRouterWithHono } from "convex-helpers/server/hono";

describe("HttpRouterWithHono", () => {
  test("preserves each route's HTTP method after an earlier GET lookup", () => {
    const app: HonoWithConvex<GenericActionCtx<any>> = new Hono();
    app.get("/users/:id", (c) => c.text(c.req.param("id")));
    app.post("/orders", (c) => c.text("created"));

    const http = new HttpRouterWithHono(app);

    expect(http.lookup("/users/42", "GET")?.slice(1)).toEqual([
      "GET",
      "/users/:id",
    ]);
    expect(http.lookup("/orders", "POST")?.slice(1)).toEqual([
      "POST",
      "/orders",
    ]);
  });

  test("reports each request's normalized method for app.all routes", () => {
    const app: HonoWithConvex<GenericActionCtx<any>> = new Hono();
    app.all("/webhook", (c) => c.text("hook"));

    const http = new HttpRouterWithHono(app);

    expect(http.lookup("/webhook", "GET")?.slice(1)).toEqual([
      "GET",
      "/webhook",
    ]);
    expect(http.lookup("/webhook", "POST")?.slice(1)).toEqual([
      "POST",
      "/webhook",
    ]);
  });

  test("resolves the matched route path when routes share a handler", () => {
    const app: HonoWithConvex<GenericActionCtx<any>> = new Hono();
    const shared = (c: any) => c.text("shared");
    app.get("/a/:id", shared);
    app.get("/b/:id", shared);
    app.post("/c/:id", shared);

    const http = new HttpRouterWithHono(app);

    expect(http.lookup("/a/1", "GET")?.slice(1)).toEqual(["GET", "/a/:id"]);
    expect(http.lookup("/b/2", "GET")?.slice(1)).toEqual(["GET", "/b/:id"]);
    expect(http.lookup("/c/3", "POST")?.slice(1)).toEqual(["POST", "/c/:id"]);
  });
});
