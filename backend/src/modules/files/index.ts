import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, renameSync } from "node:fs";
import { join } from "node:path";

import type { FileTypes } from "@medusajs/framework/types";
import { MedusaError, ModuleProvider, Modules } from "@medusajs/framework/utils";
import { LocalFileService } from "@medusajs/medusa/file-local";

// Medusa's static mount uses Express's default dotfile exclusion. Both processes
// share this volume, including the hidden directory, even with a read-only root.
function privateDirectory() {
  return join(process.cwd(), "static", ".private");
}

function checkName(name: string) {
  if (!name || name.startsWith(".") || /[/\\\0]/.test(name)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid file name");
  }
}

function uploadName(file: { filename: string; access?: string }) {
  checkName(file.filename);
  return file.access === "public" ? file.filename : `${randomUUID()}-${file.filename}`;
}

export function exportUrl(key: string) {
  return `/admin/exports/${encodeURIComponent(key)}`;
}

function fileUrl(key: string) {
  checkName(key);
  return key.startsWith("private-") ? exportUrl(key) : `/static/${encodeURIComponent(key)}`;
}

export class PlepicFileService extends LocalFileService {
  // Runs before the HTTP listener starts. Move old local-provider files out of
  // the public tree, including remnants of failed workflows. A second process
  // may have already moved a file on the same volume.
  static override validateOptions() {
    const root = join(process.cwd(), "static");
    if (!existsSync(root)) return;
    for (const entry of readdirSync(root, { withFileTypes: true })) {
      if (!entry.isFile() || !/^private-\d+-.+\.(?:csv|json)$/i.test(entry.name)) continue;
      mkdirSync(privateDirectory(), { recursive: true, mode: 0o700 });
      const source = join(root, entry.name);
      const target = join(privateDirectory(), entry.name);
      if (existsSync(target) && existsSync(source)) {
        throw new Error("Conflicting private files on the assets volume");
      }
      try {
        renameSync(source, target);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT" || !existsSync(target)) throw error;
      }
    }
  }

  constructor() {
    super(undefined, { private_upload_dir: privateDirectory() });
  }

  // LocalFileService constructs absolute URLs internally. Replace them at the
  // provider boundary, including the later lookup used by export workflows.
  override async upload(file: FileTypes.ProviderUploadFileDTO) {
    const result = await super.upload({ ...file, filename: uploadName(file) });
    return { ...result, url: fileUrl(result.key) };
  }

  override async getUploadStream(file: FileTypes.ProviderUploadStreamDTO) {
    const stream = await super.getUploadStream({ ...file, filename: uploadName(file) });
    const url = fileUrl(stream.fileKey);
    return { ...stream, url, promise: stream.promise.then((result) => ({ ...result, url })) };
  }

  override async getPresignedDownloadUrl(file: FileTypes.ProviderGetFileDTO) {
    const url = fileUrl(file.fileKey);
    await super.getPresignedDownloadUrl(file);
    return url;
  }

  // File IDs also arrive via Admin upload and import endpoints. Reject paths
  // before the parent provider can resolve one under its public root.
  override getDownloadStream(file: FileTypes.ProviderGetFileDTO) {
    checkName(file.fileKey);
    return super.getDownloadStream(file);
  }

  override getAsBuffer(file: FileTypes.ProviderGetFileDTO) {
    checkName(file.fileKey);
    return super.getAsBuffer(file);
  }

  override delete(files: FileTypes.ProviderDeleteFileDTO | FileTypes.ProviderDeleteFileDTO[]) {
    for (const file of [files].flat()) checkName(file.fileKey);
    return super.delete(files);
  }
}

export default ModuleProvider(Modules.FILE, { services: [PlepicFileService] });
