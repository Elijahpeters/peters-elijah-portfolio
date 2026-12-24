/** Cloudflare Worker entry point for the portfolio. */
import { handleImageOptimization, DEFAULT_DEVICE_SIZES, DEFAULT_IMAGE_SIZES } from "vinext/server/image-optimization";
import handler from "vinext/server/app-router-entry";
import { ohmspireApi, ohmspirePaths } from "./ohmspire-api.js";

interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  IMAGES: {
    input(stream: ReadableStream): {
      transform(options: Record<string, unknown>): {
        output(options: { format: string; quality: number }): Promise<{ response(): Response }>;
      };
    };
  };
  // Ohmspire Circuit Studio assistant. All optional: without them the
  // /_preview/ask and /_preview/parts routes answer "not set up" and the
  // Studio chat keeps its keyword matcher.
  GEMINI_API_KEY?: string;
  GROQ_API_KEY?: string;
  OHMSPIRE_PROVIDER?: string;
  PARTS?: D1Database;
  LIB?: { get(key: string): Promise<{ json(): Promise<unknown> } | null>; list(options: { prefix: string; limit: number }): Promise<{ objects: { key: string }[] }> };
  OHMSPIRE_LIMIT?: { limit(options: { key: string }): Promise<{ success: boolean }> };
}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

// Image security config. SVG sources with .svg extension auto-skip the
// optimization endpoint on the client side (served directly, no proxy).
// To route SVGs through the optimizer (with security headers), set
// dangerouslyAllowSVG: true in next.config.js and uncomment below:
// const imageConfig: ImageConfig = { dangerouslyAllowSVG: true };

const worker = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (ohmspirePaths.has(url.pathname)) {
      return ohmspireApi(request, env);
    }

    if (url.pathname === "/_vinext/image") {
      const allowedWidths = [...DEFAULT_DEVICE_SIZES, ...DEFAULT_IMAGE_SIZES];
      return handleImageOptimization(request, {
        fetchAsset: (path) => env.ASSETS.fetch(new Request(new URL(path, request.url))),
        transformImage: async (body, { width, format, quality }) => {
          const result = await env.IMAGES.input(body).transform(width > 0 ? { width } : {}).output({ format, quality });
          return result.response();
        },
      }, allowedWidths);
    }

    return handler.fetch(request, env, ctx);
  },
};

export default worker;
