/**
 * The adapter's HTTP surface: `/healthz` and `/v1/*`. No CORS, no cookies.
 */
import { Hono } from "hono";
import pkg from "../../package.json" with { type: "json" };
import { projectServiceProof } from "@prismshadow/rsi-protocol";
import { errorResponse, HttpRefusal, refuse } from "./edge.js";
import {
  mountAdapterRoutes,
  resolveBoundRouteBinding,
  type AdapterRoutesOptions,
} from "./routes.js";

export type AdapterAppOptions = AdapterRoutesOptions;

export function createAdapterApp(options: AdapterAppOptions): Hono {
  const app = new Hono();
  app.onError((err, c) => {
    if (err instanceof HttpRefusal) return refuse(c, err.status, err.code, err.message, err.phase);
    return errorResponse(c, err);
  });
  app.get("/healthz", async (c) => {
    c.header("X-UEP-Service-Version", pkg.version);
    const resolved = await resolveBoundRouteBinding(options, c.req.header("authorization"));
    const activeDriver = resolved?.binding.driver ?? options.driver;
    const instanceKey = options.projectInstance ?? process.env.RSI_LOCAL_PROJECT_INSTANCE;
    const hasProject = Boolean(instanceKey || activeDriver.project);
    return c.json({
      ok: true,
      service: "rsi-adapter",
      harness_type: activeDriver.harnessType,
      project_instance: hasProject
        ? projectServiceProof(instanceKey ?? "", "rsi-adapter", c.req.header("x-uep-nonce"))
        : undefined,
      protocol_version: "v1",
    });
  });
  mountAdapterRoutes(app, options);
  return app;
}
