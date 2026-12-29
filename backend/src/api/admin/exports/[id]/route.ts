import { pipeline } from "node:stream/promises";
import { type AuthenticatedMedusaRequest, authorize, type MedusaResponse } from "@medusajs/framework/http";
import { MedusaError, Modules, PolicyOperation } from "@medusajs/framework/utils";

import { exportUrl } from "../../../../modules/files/index.js";

// Only Medusa's export formats are downloadable. Other private files include
// internal import chunks. Never use a caller-supplied path as a file ID.
const exportKey = /^private-\d+-[a-f0-9-]{36}-(\d+-(order|customer|product|inventory-item)-exports\.(csv|json))$/;

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  res.setHeader("Cache-Control", "private, no-store");
  const actor = req.auth_context?.actor_id;
  if (!actor || req.auth_context.actor_type !== "user") {
    res.status(401).end();
    return;
  }

  const id = req.params.id;
  const match = exportKey.exec(id);
  if (!match) {
    res.status(404).end();
    return;
  }

  // Check the same permissions as the feed and the corresponding export.
  const resources = {
    order: "order",
    customer: "customer",
    product: "product",
    "inventory-item": "inventory_item",
  } as const;
  const resource = resources[match[2] as keyof typeof resources];
  await authorize([
    { resource: "notification", operation: PolicyOperation.read },
    { resource, operation: PolicyOperation.read },
  ])(req, res, () => undefined);

  // The feed is the ownership record. Failed workflows also leave notification
  // rows behind, so a link alone is insufficient to authorize a download.
  const notifications = await req.scope.resolve(Modules.NOTIFICATION).listNotifications(
    { channel: "feed", to: actor, template: "admin-ui" },
    { select: ["data", "status"] },
  );
  const url = exportUrl(id);
  const ownExport = notifications.some(({ data, status }) =>
    status === "success" && (data?.file as { url?: string } | undefined)?.url === url,
  );
  if (!ownExport) {
    res.status(404).end();
    return;
  }

  const files = req.scope.resolve(Modules.FILE);
  try {
    await files.retrieveFile(id);
  } catch (error) {
    if (!(error instanceof MedusaError) || error.type !== MedusaError.Types.NOT_FOUND) throw error;
    res.status(404).end();
    return;
  }
  const stream = await files.getDownloadStream(id);
  res.setHeader("Content-Disposition", `attachment; filename="${match[1]}"`);
  res.setHeader("Content-Type", match[3] === "csv" ? "text/csv; charset=utf-8" : "application/json");
  res.setHeader("X-Content-Type-Options", "nosniff");
  await pipeline(stream, res);
}
