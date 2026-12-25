import vinext from "vinext";
import { defineConfig } from "vite";

const workerConfig = {
  main: "./worker/index.ts",
  workers_dev: false,
  preview_urls: false,
  compatibility_flags: ["nodejs_compat"],
  assets: { binding: "ASSETS" },
  images: { binding: "IMAGES" },
  workers_dev: true,
  d1_databases: [
    {
      binding: "DB",
      database_name: "peters-elijah-portfolio",
      database_id: "ca4f81aa-1994-4fff-b137-11fe2b705ecb",
    },
    {
      binding: "PARTS",
      database_name: "ohmspire-parts",
      database_id: "5effb711-d077-493f-bd60-3caa18f926d9",
    },
  ],
  r2_buckets: [
    { binding: "LIB", bucket_name: "ohmspire-parts" },
  ],
};

export default defineConfig(async () => {
  // Keep Wrangler and Miniflare state project-local. These are non-secret tool
  // settings; application environment belongs in ignored `.env*` files.
  process.env.WRANGLER_WRITE_LOGS ??= "false";
  process.env.WRANGLER_LOG_PATH ??= ".wrangler/logs";
  process.env.MINIFLARE_REGISTRY_PATH ??= ".wrangler/registry";

  // Wrangler snapshots its log path while the Cloudflare plugin is imported.
  const { cloudflare } = await import("@cloudflare/vite-plugin");

  return {
    plugins: [
      vinext(),
      cloudflare({
        viteEnvironment: { name: "rsc", childEnvironments: ["ssr"] },
        config: workerConfig,
      }),
    ],
  };
});
