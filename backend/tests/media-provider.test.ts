import { once } from "node:events";
import { access, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { Modules } from "@medusajs/framework/utils";
import { describe, expect, it } from "vitest";

import { GET } from "../src/api/admin/exports/[id]/route.js";
import { mediaRootForBaseDir } from "../src/config/runtime.js";
import { PlepicFileService } from "../src/modules/files/index.js";

const requiredEnvironment: Record<string, string> = {
  DATABASE_URL: "postgres://app:password@database:5432/medusa",
  JWT_SECRET: "validation-jwt-secret",
  COOKIE_SECRET: "validation-cookie-secret",
  STORE_CORS: "https://store.example.test",
  ADMIN_CORS: "https://admin.example.test",
  AUTH_CORS: "https://store.example.test",
  REDIS_HOST: "redis.example.test",
  REDIS_PORT: "6379",
  REDIS_PASSWORD: "validation-redis-password",
  STRIPE_SECRET_KEY: "synthetic_validation",
  STRIPE_WEBHOOK_SECRET: "whsec_validation",
  STRIPE_PAYMENT_METHOD_CONFIGURATION_ID: "pmc_validation",
  SMTP_HOST: "smtp.example.test",
  SMTP_PORT: "587",
  SMTP_USERNAME: "validation-smtp-user",
  SMTP_PASSWORD: "validation-smtp-password",
  SMTP_FROM_NAME: "Plepic Games Test",
  SMTP_ENVELOPE_FROM: "orders@example.test",
  CONTACT_MAIL_RECIPIENT: "contact@example.test",
  TURNSTILE_SECRET_KEY: "validation-turnstile-secret",
  MERCHANT_LEGAL_NAME: "Example Games OU",
  MERCHANT_REGISTERED_ADDRESS: "Example Street 1, Tallinn",
  MERCHANT_CONTACT_ADDRESS: "legal@example.test",
  MERCHANT_RETURN_ADDRESS: "Return Street 2, Tallinn",
};

/**
 * The framework's compiled express loader, found by walking up from the
 * directory the suite started in — the backend workspace when the suite is run
 * on its own, the repository root when `scripts/validate` runs it.
 */
const suiteRoot = process.cwd();

async function frameworkExpressLoader(): Promise<string> {
  const suffix = join(
    "node_modules",
    "@medusajs",
    "framework",
    "dist",
    "http",
    "express-loader.js",
  );

  for (let directory = suiteRoot; ; directory = dirname(directory)) {
    const candidate = join(directory, suffix);
    try {
      await access(candidate);
      return candidate;
    } catch {
      if (dirname(directory) === directory) {
        throw new Error(`@medusajs/framework is not installed above ${suiteRoot}`);
      }
    }
  }
}

interface ProviderDeclaration {
  readonly resolve?: unknown;
  readonly id?: unknown;
  readonly options?: Record<string, unknown>;
}

/** The File module exactly as `medusa-config.ts` hands it to the framework. */
async function registeredFileProvider(): Promise<ProviderDeclaration> {
  Object.assign(process.env, requiredEnvironment);
  const loaded = (await import("../medusa-config.js")) as unknown as Record<string, unknown>;
  const config = (loaded.default ?? loaded) as {
    modules?: Record<string, { options?: { providers?: ProviderDeclaration[] } }>;
  };
  const providers = config.modules?.file?.options?.providers ?? [];
  const provider = providers[0];
  if (provider === undefined) throw new Error("the backend registers no file provider");
  return provider;
}

describe("the file provider the backend registers", () => {
  it("serves public uploads and keeps private exports behind the owner's Admin session", async () => {
    const provider = await registeredFileProvider();
    expect(provider.resolve).toBe("./src/modules/files");

    const root = await mkdtemp(join(tmpdir(), "plepic-file-provider-"));
    const previousCwd = process.cwd();
    const media = mediaRootForBaseDir(root);
    const loaderPath = await frameworkExpressLoader();
    const require_ = createRequire(loaderPath);
    const app = require_("express")();
    require_(loaderPath).serveStaticFiles(app, media);
    const server = createServer(app);
    process.chdir(root);
    try {
      const service = new PlepicFileService();
      const upload = await service.upload({
        filename: "lunar-base-box.webp",
        mimeType: "image/webp",
        content: Buffer.from("box").toString("base64"),
        access: "public",
      });
      expect(upload.url).toBe(`/static/${upload.key}`);
      expect(await readFile(join(media, upload.key), "utf8")).toBe("box");

      const legacy = "private-123-456-order-exports.csv";
      await writeFile(join(media, legacy), "old data");
      await writeFile(join(media, "private-123-cover.webp"), "cover");
      PlepicFileService.validateOptions();
      PlepicFileService.validateOptions();
      expect(await readFile(join(media, ".private", legacy), "utf8")).toBe("old data");

      const stream = await service.getUploadStream({
        filename: "123-order-exports.csv",
        mimeType: "text/csv",
      });
      stream.writeStream.end("id\n1\n");
      const { key, url } = await stream.promise;
      expect(url).toBe(`/admin/exports/${key}`);
      expect(stream.url).toBe(url);
      expect(await service.getPresignedDownloadUrl({ fileKey: key })).toBe(url);
      expect(await readdir(media)).toEqual([".private", upload.key, "private-123-cover.webp"]);
      expect(() => service.getAsBuffer({ fileKey: `.private/${key}` })).toThrow();

      const services = {
        [Modules.FILE]: {
          retrieveFile: (id: string) => service.getPresignedDownloadUrl({ fileKey: id }),
          getDownloadStream: (id: string) => service.getDownloadStream({ fileKey: id }),
        },
        [Modules.NOTIFICATION]: {
          listNotifications: ({ to }: { to: string }) => {
            if (to === "other") return [];
            return [{ data: { file: { url } }, status: to === "owner" ? "success" : "failure" }];
          },
        },
      };
      app.get("/admin/exports/:id", (req: Parameters<typeof GET>[0], res: Parameters<typeof GET>[1]) => {
        const actor = req.get("x-test-actor");
        Object.assign(req, {
          auth_context: actor && { actor_type: "user", actor_id: actor },
          scope: { resolve: (name: keyof typeof services) => services[name] },
        });
        return GET(req, res);
      });
      server.listen(0, "127.0.0.1");
      await once(server, "listening");
      const address = server.address();
      if (!address || typeof address === "string") throw new Error("Missing test address");
      const origin = `http://127.0.0.1:${address.port}`;
      expect(await (await fetch(origin + upload.url)).text()).toBe("box");
      expect(await (await fetch(origin + "/static/private-123-cover.webp")).text()).toBe("cover");
      for (const path of [legacy, key, `.private/${key}`, `%2eprivate/${key}`]) {
        expect((await fetch(`${origin}/static/${path}`)).status).toBe(404);
      }

      const download = (actor: string) => fetch(origin + url, { headers: { "x-test-actor": actor } });
      expect((await download("")).status).toBe(401);
      expect((await download("other")).status).toBe(404);
      expect((await download("failed")).status).toBe(404);
      const response = await download("owner");
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(response.headers.get("content-disposition")).toBe('attachment; filename="123-order-exports.csv"');
      expect(await response.text()).toBe("id\n1\n");
      await service.delete({ fileKey: key });
      expect((await download("owner")).status).toBe(404);
    } finally {
      server.close();
      process.chdir(previousCwd);
      await rm(root, { recursive: true, force: true });
    }
  });
});
