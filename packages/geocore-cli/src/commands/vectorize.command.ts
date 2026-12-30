import * as path from "node:path";
import { loadConfig } from "../config/load-config.js";
import { discoverKnowledgeFiles } from "../fs/discover-files.js";
import { readKnowledgeFiles } from "../fs/read-knowledge-files.js";
import { loadKnowledgeDataset } from "@mormo_mossaab/geocore";
import {
  vectorizeDataset,
  MemoryVectorStore,
  DeterministicEmbeddingProvider,
  OpenAiEmbeddingProvider,
  EmbeddingProvider,
} from "@mormo_mossaab/geocore-vector";
import { CliError } from "../utils/cli-error.js";

export type VectorizeProvider = "local" | "openai";

export type VectorizeCommandOptions = {
  config?: string;
  knowledgeDir?: string;
  /** "local" (default) runs on this computer; "openai" sends the public content to the paid OpenAI API. */
  provider?: VectorizeProvider;
  dim?: number;
  apiKey?: string;
  json?: boolean;
};

const DEFAULT_LOCAL_DIMENSION = 64;

function createProvider(options: VectorizeCommandOptions): EmbeddingProvider {
  if (options.provider !== "openai") {
    if (options.apiKey !== undefined) {
      throw new CliError("COMMAND_ERROR", "--api-key is only used by vectorize together with --provider openai.");
    }
    return new DeterministicEmbeddingProvider(options.dim ?? DEFAULT_LOCAL_DIMENSION);
  }

  const apiKey = (options.apiKey ?? process.env.OPENAI_API_KEY ?? "").trim();
  if (!apiKey) {
    throw new CliError(
      "COMMAND_ERROR",
      "--provider openai needs an API key: set OPENAI_API_KEY or pass a non-empty --api-key."
    );
  }
  return new OpenAiEmbeddingProvider({ apiKey, dimensions: options.dim });
}

export async function vectorizeCommand(options: VectorizeCommandOptions = {}): Promise<void> {
  const providerName = options.provider ?? "local";
  const provider = createProvider(options);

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

  if (!options.json) {
    console.log(
      providerName === "openai"
        ? "Provider: openai (the text of the public objects is sent to the paid OpenAI API)"
        : "Provider: local (deterministic embeddings, nothing leaves this computer)"
    );
  }

  // The CLI has no persistent vector store: this run measures what would be indexed.
  const store = new MemoryVectorStore();
  const report = await vectorizeDataset(dataset, store, provider);

  if (options.json) {
    console.log(
      JSON.stringify(
        {
          status: "ok",
          datasetId: dataset.id,
          provider: providerName,
          dimension: provider.getDimension(),
          persisted: false,
          ...report,
        },
        null,
        2
      )
    );
  } else {
    console.log(`\n🧠 GeoCore vectorization check complete`);
    console.log(`-----------------------------------`);
    console.log(`📚 Dataset:          ${dataset.name}`);
    console.log(`📐 Dimensions:       ${provider.getDimension()}D`);
    console.log(`📄 Public objects:   ${report.objectsProcessed}`);
    console.log(`🧩 Chunks:           ${report.chunksGenerated}`);
    console.log(`⚡ Vectors computed: ${report.vectorsIndexed}`);
    console.log(`⏱️  Duration:         ${report.durationMs}ms`);
    console.log(`-----------------------------------`);
    console.log(`The vectors were kept in memory for this run only: the index was not saved.`);
    console.log(`geocore serve builds its own index when it answers the first hybrid search.\n`);
  }
}
