// Repository typecheck only. Penguin maps /plugin to .harness/plugin.d.ts
// when loading a workbench. The npm package exposes these types via /api.
import type {
  WorkbenchRequest as ApiWorkbenchRequest,
  WorkbenchResponse as ApiWorkbenchResponse,
} from "@prismshadow/penguin-server/api";

declare module "@prismshadow/penguin-server/plugin" {
  export type WorkbenchRequest = ApiWorkbenchRequest;
  export type WorkbenchResponse = ApiWorkbenchResponse;
}
