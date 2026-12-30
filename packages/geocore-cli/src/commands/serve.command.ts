import * as path from "node:path";
import { loadConfig } from "../config/load-config.js";
import { discoverKnowledgeFiles } from "../fs/discover-files.js";
import { readKnowledgeFiles } from "../fs/read-knowledge-files.js";
import { isPublicKnowledgeObject, loadKnowledgeDataset } from "@mormo_mossaab/geocore";
import { createGeoCoreServer } from "@mormo_mossaab/geocore-server";
import { formatLoaderDiagnostic, relevantLoaderDiagnostics } from "../output/format-loader-diagnostics.js";
import { CliError } from "../utils/cli-error.js";
import { toListenError } from "../utils/listen-error.js";

export type ServeCommandOptions = {
  config?: string;
  knowledgeDir?: string;
  port?: number;
  host?: string;
  siteUrl?: string;
  apiKey?: string;
  json?: boolean;
};

export async function serveCommand(options: ServeCommandOptions = {}): Promise<void> {
  // A blank key would silently start the server without authentication, typically because a
  // shell variable expanded to nothing (in PowerShell "$NAME" is not the environment variable).
  if (options.apiKey !== undefined && options.apiKey.trim() === "") {
    throw new CliError(
      "COMMAND_ERROR",
      "--api-key is empty. Pass a non-empty key, or leave out --api-key to serve without one " +
        "(in PowerShell, read an environment variable as $env:NAME)."
    );
  }

  const config = loadConfig(options.config, {
    knowledgeDir: options.knowledgeDir,
  });

  const baseDir = options.config ? path.dirname(path.resolve(options.config)) : process.cwd();
  const effectiveKnowledgeDir = path.isAbsolute(config.knowledgeDir)
    ? config.knowledgeDir
    : path.resolve(baseDir, config.knowledgeDir);

  const files = await discoverKnowledgeFiles({
    knowledgeDir: effectiveKnowledgeDir,
    include: config.include,
    exclude: config.exclude,
  });

  const rawInputs = await readKnowledgeFiles(files);

  const dataset = loadKnowledgeDataset({
    id: "cli-dataset",
    name: config.siteName,
    inputs: rawInputs,
  });

  const publicObjectsCount = dataset.objects.filter(isPublicKnowledgeObject).length;
  // Each input yields one record at most: the difference is what the loader rejected.
  const loadedCount = [
    dataset.objects,
    dataset.entities,
    dataset.relationships,
    dataset.collections,
    dataset.taxonomyTerms,
    dataset.glossaryEntries,
    dataset.sources,
    dataset.citations,
    dataset.media,
  ].reduce((sum, records) => sum + records.length, 0);
  const rejectedCount = rawInputs.length - loadedCount;
  const diagnostics = relevantLoaderDiagnostics(dataset.diagnostics);

  const requestedPort = options.port ?? 3000;
  // Loopback by default: exposing the API on the network is an explicit --host 0.0.0.0.
  const host = options.host ?? "127.0.0.1";
  const siteUrl = options.siteUrl ?? config.siteUrl;

  const authOptions = options.apiKey
    ? { apiKeys: [options.apiKey] }
    : undefined;

  const serverInstance = createGeoCoreServer({
    dataset,
    port: requestedPort,
    host,
    siteUrl,
    auth: authOptions,
  });

  const { url, port } = await serverInstance.listen(requestedPort, host).catch((err: unknown) => {
    throw toListenError(err, { port: requestedPort, host });
  });

  if (options.json) {
    console.log(
      JSON.stringify(
        {
          status: "running",
          url,
          port,
          host,
          datasetId: dataset.id,
          objectsCount: dataset.objects.length,
          publicObjectsCount,
          rejectedCount,
          diagnostics,
          openapiUrl: `${url}/api/openapi.json`,
          healthUrl: `${url}/api/health`,
        },
        null,
        2
      )
    );
  } else {
    console.log(`\n🚀 GeoCore HTTP REST Server started successfully!`);
    console.log(`--------------------------------------------------`);
    console.log(`📡 URL:          ${url}`);
    console.log(`📚 Dataset:      ${dataset.name} (${dataset.id})`);
    console.log(`📄 Objects:      ${publicObjectsCount} public / ${dataset.objects.length} total`);
    if (rejectedCount > 0) {
      console.log(`⛔ Rejected:     ${rejectedCount} invalid knowledge entries (not served)`);
    }
    console.log(`📑 OpenAPI Docs: ${url}/api/openapi.json`);
    console.log(`🩺 Health check: ${url}/api/health`);
    console.log(`🔍 Search API:   ${url}/api/search?q=...`);
    console.log(`🧠 Hybrid Search:${url}/api/search/hybrid?q=...`);
    console.log(`🤖 AI Context:   ${url}/api/context/:id`);
    console.log(`--------------------------------------------------\n`);
    for (const diagnostic of diagnostics) {
      console.error(formatLoaderDiagnostic(diagnostic));
    }
  }

  // Graceful shutdown handlers
  const shutdown = async () => {
    await serverInstance.close();
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
