import type {
  KnowledgeObject,
  KnowledgeEntity,
  KnowledgeCitation,
  KnowledgeSource,
  MediaAsset,
  KnowledgeRelationship,
  KnowledgeCollection,
  TaxonomyTerm,
  GlossaryEntry,
  KnowledgeDataset,
} from "@mormo_mossaab/geocore";

/** All given criteria must match. `limit` and `offset` apply last, on results ordered by id. */
export type ObjectQueryFilter = {
  status?: string;
  /**
   * Audience of the result, as in the GeoCore API: "public" keeps the objects accepted by
   * `isPublicKnowledgeObject`; "internal" adds drafts and internal objects. Neither returns
   * `private` or `hidden` objects; omit the filter to list every stored object.
   */
  visibility?: "public" | "internal";
  language?: string;
  /** Keeps objects that have at least one of these tags. */
  tags?: string[];
  /** Maximum number of results; `0` returns none. */
  limit?: number;
  /** Number of results to skip, with or without a `limit`. */
  offset?: number;
};

export type EntityQueryFilter = {
  type?: string;
  language?: string;
  status?: string;
  limit?: number;
};

export type CitationQueryFilter = {
  targetId?: string;
  sourceId?: string;
  purpose?: string;
  status?: string;
};

export type MediaAssetQueryFilter = {
  type?: string;
  /** Exact declared visibility of the asset. */
  visibility?: "public" | "internal";
  status?: string;
  relatedObjectId?: string;
};

/**
 * Universal Knowledge Repository interface for GeoCore storage engines.
 *
 * Optional methods were added after the first release: implementations without them stay
 * valid, and `syncDatasetToRepository` skips what the repository cannot store.
 */
export interface KnowledgeRepository {
  // Knowledge Objects
  getObject(id: string): Promise<KnowledgeObject | null>;
  listObjects(filter?: ObjectQueryFilter): Promise<KnowledgeObject[]>;
  saveObject(object: KnowledgeObject): Promise<void>;
  deleteObject(id: string): Promise<boolean>;

  // Entities
  getEntity(id: string): Promise<KnowledgeEntity | null>;
  listEntities(filter?: EntityQueryFilter): Promise<KnowledgeEntity[]>;
  saveEntity(entity: KnowledgeEntity): Promise<void>;
  deleteEntity(id: string): Promise<boolean>;

  // Citations & Sources
  getCitation(id: string): Promise<KnowledgeCitation | null>;
  listCitations(filter?: CitationQueryFilter): Promise<KnowledgeCitation[]>;
  saveCitation(citation: KnowledgeCitation): Promise<void>;
  deleteCitation(id: string): Promise<boolean>;

  getSource(id: string): Promise<KnowledgeSource | null>;
  listSources(): Promise<KnowledgeSource[]>;
  saveSource(source: KnowledgeSource): Promise<void>;
  deleteSource(id: string): Promise<boolean>;

  // Media
  getMedia(id: string): Promise<MediaAsset | null>;
  listMedia(filter?: MediaAssetQueryFilter): Promise<MediaAsset[]>;
  saveMedia(media: MediaAsset): Promise<void>;
  deleteMedia(id: string): Promise<boolean>;

  // Graph Traversal
  getRelationships(nodeId?: string): Promise<KnowledgeRelationship[]>;
  saveRelationship(relationship: KnowledgeRelationship): Promise<void>;
  deleteRelationship(id: string): Promise<boolean>;

  // Collections, Taxonomy & Glossary
  getCollection?(id: string): Promise<KnowledgeCollection | null>;
  listCollections?(): Promise<KnowledgeCollection[]>;
  saveCollection?(collection: KnowledgeCollection): Promise<void>;
  deleteCollection?(id: string): Promise<boolean>;

  getTaxonomyTerm?(id: string): Promise<TaxonomyTerm | null>;
  listTaxonomyTerms?(): Promise<TaxonomyTerm[]>;
  saveTaxonomyTerm?(term: TaxonomyTerm): Promise<void>;
  deleteTaxonomyTerm?(id: string): Promise<boolean>;

  getGlossaryEntry?(id: string): Promise<GlossaryEntry | null>;
  listGlossaryEntries?(): Promise<GlossaryEntry[]>;
  saveGlossaryEntry?(entry: GlossaryEntry): Promise<void>;
  deleteGlossaryEntry?(id: string): Promise<boolean>;

  /**
   * Runs `work` on a repository whose writes are all committed, or all rolled back when
   * `work` rejects. Only defined when the storage engine supports it.
   */
  transaction?<T>(work: (repository: KnowledgeRepository) => Promise<T>): Promise<T>;

  // Full Dataset Import / Export
  importDataset(dataset: KnowledgeDataset): Promise<{ importedObjects: number; importedEntities: number }>;
  exportDataset(id: string, name?: string): Promise<KnowledgeDataset>;
}
