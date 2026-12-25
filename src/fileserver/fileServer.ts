import express from "express";
import { mkdirSync } from "node:fs";
import type { Server } from "node:http";
import { getRuntimeConfig } from "../config/runtime";

type FileServerOptions = Readonly<{
  uploadDir?: string;
  host?: string;
  port?: number;
}>;

export function startFileServer(options: FileServerOptions = {}): Server {
  const runtimeConfig = getRuntimeConfig();
  const uploadDir = options.uploadDir ?? runtimeConfig.fileServer.uploadDir;
  const host = options.host ?? runtimeConfig.fileServer.host;
  const port = options.port ?? runtimeConfig.fileServer.port;

  mkdirSync(uploadDir, { recursive: true });

  const app = express();
  app.disable("x-powered-by");
  app.use("/uploads", (req, res, next) => {
    // Never expose archived game source or backup files through uploads.
    let segments: string[];
    try { segments = decodeURIComponent(req.path).split(/[\\/]/u); }
    catch { res.status(400).end(); return; }
    if (segments.some(segment => /^TYPE-S(?:$|[_.\s])/iu.test(segment))) {
      res.status(404).end();
      return;
    }
    next();
  });
  app.use("/uploads", express.static(uploadDir));

  return app.listen(port, host, () => {
    const publiclyBound = host === "0.0.0.0" || host === "::";
    const labelHost = publiclyBound ? "localhost" : host;
    console.log(`[file-server] http://${labelHost}:${port}/uploads/`);
    if (publiclyBound) {
      console.warn(
        `[file-server] WARNING: /uploads is unauthenticated and bound to all interfaces (${host}).`,
      );
    }
  });
}
