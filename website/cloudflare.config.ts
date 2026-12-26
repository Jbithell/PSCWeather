import { bindings, defineConfig, exports, triggers } from "cf/config";

// D1 migrations aren't configured here - the directory and table are passed to
// `cf d1 migrations apply` by the `db:migrate` scripts in package.json.
export default defineConfig({
  worker: {
    name: "pscweather",
    compatibilityDate: "2025-04-05",
    compatibilityFlags: ["nodejs_compat"],
    entrypoint: "./workers/app.ts",
    workersDev: true,
    previewUrls: false,
    observability: {
      logs: {
        enabled: true,
        headSamplingRate: 1,
        persist: true,
        invocationLogs: true,
      },
    },
    assets: {
      runWorkerFirst: false,
    },
    triggers: [
      triggers.scheduled({ schedule: "30 2 * * *" }), // every day at 2:30 AM UTC
    ],
    env: {
      DB: bindings.d1({
        name: "pscweather",
        id: "ccfaf6e2-70d5-4d1f-b44e-c2c182e346ea",
      }),
      KV: bindings.kv({
        id: "1af1b5224b494242aba4b7eecdfb9fb1",
      }),
      R2_BUCKET: bindings.r2({
        name: "pscweather",
      }),
      WORKFLOW_OVERNIGHT_SAVE_TO_R2: bindings.workflow({
        name: "PSCWeather-SaveToR2Overnight",
        worker: "pscweather",
        exportName: "OvernightSaveToR2",
      }),
      CF_VERSION_METADATA: bindings.versionMetadata(),
    },
    exports: {
      OvernightSaveToR2: exports.workflow({
        name: "PSCWeather-SaveToR2Overnight",
      }),
    },
  },
});
