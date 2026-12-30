import type {
  KnowledgeStatus,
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
import type {
  KnowledgeRepository,
  ObjectQueryFilter,
  EntityQueryFilter,
  CitationQueryFilter,
  MediaAssetQueryFilter,
} from "../repository/repository-interface.js";
import {
  hasObjectContentFilter,
  matchesMediaContent,
  matchesObjectContent,
  paginate,
  toPageBound,
} from "../repository/query-filters.js";

/**
 * SQL Schema definition for GeoCore database engines (PostgreSQL / SQLite).
 */
export const GEOCORE_SQL_SCHEMA = `
CREATE TABLE IF NOT EXISTS geocore_objects (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT,
  body TEXT NOT NULL,
  language TEXT NOT NULL,
  status TEXT NOT NULL,
  version TEXT NOT NULL,
  author TEXT,
  metadata_json TEXT,
  tags_json TEXT,
  data_json TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS geocore_entities (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  canonical_name TEXT NOT NULL,
  definition TEXT NOT NULL,
  language TEXT NOT NULL,
  status TEXT NOT NULL,
  data_json TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS geocore_citations (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL,
  target_id TEXT NOT NULL,
  purpose TEXT NOT NULL,
  status TEXT NOT NULL,
  confidence TEXT,
  quote TEXT,
  paraphrase TEXT,
  data_json TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS geocore_sources (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL,
  trust_level TEXT,
  url TEXT,
  data_json TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS geocore_media (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL,
  visibility TEXT NOT NULL,
  source TEXT NOT NULL,
  data_json TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS geocore_relationships (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL,
  target_id TEXT NOT NULL,
  type TEXT NOT NULL,
  strength TEXT NOT NULL,
  data_json TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS geocore_collections (
  id TEXT PRIMARY KEY,
  status TEXT,
  data_json TEXT NOT NULL,
  created_at TEXT,
  updated_at TEXT
);

CREATE TABLE IF NOT EXISTS geocore_taxonomy_terms (
  id TEXT PRIMARY KEY,
  status TEXT,
  data_json TEXT NOT NULL,
  created_at TEXT,
  updated_at TEXT
);

CREATE TABLE IF NOT EXISTS geocore_glossary_entries (
  id TEXT PRIMARY KEY,
  status TEXT,
  data_json TEXT NOT NULL,
  created_at TEXT,
  updated_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_objects_status ON geocore_objects(status);
CREATE INDEX IF NOT EXISTS idx_objects_language ON geocore_objects(language);
CREATE INDEX IF NOT EXISTS idx_citations_target ON geocore_citations(target_id);
CREATE INDEX IF NOT EXISTS idx_relationships_source ON geocore_relationships(source_id);
CREATE INDEX IF NOT EXISTS idx_relationships_target ON geocore_relationships(target_id);
`;

/**
 * Columns added after the first release. Databases created by earlier versions are
 * migrated in init(); data_json holds the full record so no field is lost on round-trip.
 */
const ADDED_COLUMNS: Array<{ table: string; column: string }> = [
  { table: "geocore_objects", column: "data_json" },
  { table: "geocore_relationships", column: "data_json" },
];

/** SQLSTATE duplicate_column. PostgreSQL messages are translated (lc_messages), codes are not. */
const PG_DUPLICATE_COLUMN = "42701";

function isDuplicateColumnError(err: unknown): boolean {
  if (typeof err === "object" && err !== null && "code" in err && err.code === PG_DUPLICATE_COLUMN) return true;
  const message = err instanceof Error ? err.message : String(err);
  return /duplicate column|already exists/i.test(message);
}

/** A value that can be bound to a SQL parameter. */
export type SqlParam = string | number | null;

type ObjectRow = {
  id: string;
  slug: string;
  title: string;
  summary: string | null;
  body: string;
  language: string;
  status: string;
  version: string;
  author: string | null;
  metadata_json: string | null;
  tags_json: string | null;
  data_json: string | null;
  created_at: string;
  updated_at: string;
};

type EntityRow = {
  id: string;
  type: string;
  canonical_name: string;
  definition: string;
  language: string;
  status: string;
  data_json: string | null;
  created_at: string;
  updated_at: string;
};

type RelationshipRow = {
  id: string;
  source_id: string;
  target_id: string;
  type: string;
  strength: string;
  data_json: string | null;
  created_at: string;
  updated_at: string;
};

/** Tables that only hold the record as JSON next to a few informative columns. */
type JsonTable = "geocore_collections" | "geocore_taxonomy_terms" | "geocore_glossary_entries";

/** Tables whose rows carry the complete record as JSON (citations, sources, media). */
type DataJsonRow = { data_json: string | null };

function rowToObject(row: ObjectRow): KnowledgeObject {
  if (row.data_json) return JSON.parse(row.data_json) as KnowledgeObject;
  // Rows written before data_json existed only carry the indexed columns.
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    summary: row.summary ?? "",
    body: row.body,
    language: row.language,
    // Enum columns are trusted: they were written from typed records.
    status: row.status as KnowledgeStatus,
    version: row.version,
    author: row.author ?? "",
    metadata: row.metadata_json ? JSON.parse(row.metadata_json) : undefined,
    tags: row.tags_json ? JSON.parse(row.tags_json) : undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function rowToRelationship(row: RelationshipRow): KnowledgeRelationship {
  if (row.data_json) return JSON.parse(row.data_json) as KnowledgeRelationship;
  return {
    id: row.id,
    sourceId: row.source_id,
    targetId: row.target_id,
    type: row.type as KnowledgeRelationship["type"],
    strength: row.strength as KnowledgeRelationship["strength"],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Builds a portable upsert (SQLite >= 3.24 and PostgreSQL >= 9.5):
 * insert the row, or update every column except `id` when the id already exists.
 */
function buildUpsert(table: string, columns: string[]): string {
  const updates = columns
    .filter((c) => c !== "id")
    .map((c) => `${c} = excluded.${c}`)
    .join(", ");
  return (
    `INSERT INTO ${table} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")}) ` +
    `ON CONFLICT (id) DO UPDATE SET ${updates}`
  );
}

export type SqlRepositoryOptions = {
  /**
   * Bind parameter style expected by the driver: "sqlite" keeps `?` (SQLite), "postgres"
   * rewrites them to `$1, $2, …` (pg, PGlite). Defaults to "sqlite". MySQL is not supported:
   * it has no `INSERT … ON CONFLICT`, which every write uses.
   */
  placeholders?: "sqlite" | "postgres";
};

export interface SqlDatabaseDriver {
  exec(sql: string): Promise<void>;
  query<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): Promise<T[]>;
  run(sql: string, params?: SqlParam[]): Promise<{ changes: number }>;
  /**
   * Optional. Runs `work` in one database transaction: commit when it resolves, roll back and
   * rethrow when it rejects. Every statement of `work` must go through the driver it receives,
   * bound to a single connection. When present, imports and syncs are atomic.
   */
  transaction?<T>(work: (driver: SqlDatabaseDriver) => Promise<T>): Promise<T>;
}

/** Hides `transaction`: single-connection drivers pass themselves, and transactions do not nest. */
function insideTransaction(driver: SqlDatabaseDriver): SqlDatabaseDriver {
  return {
    exec: (sql) => driver.exec(sql),
    query: (sql, params) => driver.query(sql, params),
    run: (sql, params) => driver.run(sql, params),
  };
}

/**
 * SQL-backed KnowledgeRepository adapter for SQLite or PostgreSQL.
 */
export class SqlKnowledgeRepository implements KnowledgeRepository {
  private driver: SqlDatabaseDriver;
  private placeholders: "sqlite" | "postgres";

  /** Defined only when the driver has `transaction`, so its presence means atomic writes. */
  readonly transaction?: KnowledgeRepository["transaction"];

  constructor(driver: SqlDatabaseDriver, options: SqlRepositoryOptions = {}) {
    this.driver = driver;
    this.placeholders = options.placeholders ?? "sqlite";
    if (driver.transaction) {
      this.transaction = (work) => driver.transaction!((tx) => work(new SqlKnowledgeRepository(insideTransaction(tx), options)));
    }
  }

  /** Orders by id in byte order, whatever the collation of a PostgreSQL database. */
  private get orderById(): string {
    return this.placeholders === "postgres" ? ' ORDER BY id COLLATE "C"' : " ORDER BY id";
  }

  /** Our statements never contain a literal `?`, so every `?` is a bind parameter. */
  private toDriverSql(sql: string): string {
    if (this.placeholders === "sqlite") return sql;
    let index = 0;
    return sql.replace(/\?/g, () => `$${++index}`);
  }

  private query<T>(sql: string, params?: SqlParam[]): Promise<T[]> {
    return this.driver.query<T>(this.toDriverSql(sql), params);
  }

  private run(sql: string, params?: SqlParam[]): Promise<{ changes: number }> {
    return this.driver.run(this.toDriverSql(sql), params);
  }

  async init(): Promise<void> {
    await this.driver.exec(GEOCORE_SQL_SCHEMA);
    for (const { table, column } of ADDED_COLUMNS) {
      if (await this.hasColumn(table, column)) continue;
      try {
        await this.driver.exec(`ALTER TABLE ${table} ADD COLUMN ${column} TEXT`);
      } catch (err) {
        // Another process may have added the column since the check.
        if (!isDuplicateColumnError(err)) throw err;
      }
    }
  }

  /**
   * Selecting the column is the only check that works on every engine without reading its
   * catalog. Any other cause of failure shows up again in the ALTER TABLE that follows.
   */
  private async hasColumn(table: string, column: string): Promise<boolean> {
    try {
      await this.query(`SELECT ${column} FROM ${table} WHERE 1=0`);
      return true;
    } catch {
      return false;
    }
  }

  // Tables holding whole records as JSON
  private async getRecord<T>(table: JsonTable, id: string): Promise<T | null> {
    const rows = await this.query<{ data_json: string }>(`SELECT data_json FROM ${table} WHERE id = ? LIMIT 1`, [id]);
    return rows.length > 0 ? (JSON.parse(rows[0].data_json) as T) : null;
  }

  private async listRecords<T>(table: JsonTable): Promise<T[]> {
    const rows = await this.query<{ data_json: string }>(`SELECT data_json FROM ${table}${this.orderById}`);
    return rows.map((r) => JSON.parse(r.data_json) as T);
  }

  private async saveRecord(
    table: JsonTable,
    record: { id: string; status?: string; createdAt?: string; updatedAt?: string }
  ): Promise<void> {
    await this.run(buildUpsert(table, ["id", "status", "data_json", "created_at", "updated_at"]), [
      record.id,
      record.status ?? null,
      JSON.stringify(record),
      record.createdAt ?? null,
      record.updatedAt ?? null,
    ]);
  }

  private async deleteRecord(table: JsonTable, id: string): Promise<boolean> {
    const res = await this.run(`DELETE FROM ${table} WHERE id = ?`, [id]);
    return res.changes > 0;
  }

  // Objects
  async getObject(id: string): Promise<KnowledgeObject | null> {
    const rows = await this.query<ObjectRow>(
      "SELECT * FROM geocore_objects WHERE id = ? LIMIT 1",
      [id]
    );
    if (!rows || rows.length === 0) return null;
    return rowToObject(rows[0]);
  }

  async listObjects(filter?: ObjectQueryFilter): Promise<KnowledgeObject[]> {
    let sql = "SELECT * FROM geocore_objects WHERE 1=1";
    const params: SqlParam[] = [];

    if (filter?.status) {
      sql += " AND status = ?";
      params.push(filter.status);
    }
    if (filter?.language) {
      sql += " AND language = ?";
      params.push(filter.language);
    }
    sql += this.orderById;

    // Visibility and tags live in the JSON record: with them, page after filtering here.
    const limit = toPageBound(filter?.limit);
    if (hasObjectContentFilter(filter) || limit === undefined) {
      const rows = await this.query<ObjectRow>(sql, params);
      return paginate(rows.map(rowToObject).filter((o) => matchesObjectContent(o, filter)), filter);
    }

    const rows = await this.query<ObjectRow>(`${sql} LIMIT ? OFFSET ?`, [
      ...params,
      limit,
      toPageBound(filter?.offset) ?? 0,
    ]);
    return rows.map(rowToObject);
  }

  async saveObject(object: KnowledgeObject): Promise<void> {
    await this.run(
      buildUpsert("geocore_objects", ["id", "slug", "title", "summary", "body", "language", "status", "version", "author", "metadata_json", "tags_json", "data_json", "created_at", "updated_at"]),
      [
        object.id,
        object.slug,
        object.title,
        object.summary,
        object.body,
        object.language,
        object.status,
        object.version,
        object.author,
        object.metadata ? JSON.stringify(object.metadata) : null,
        object.tags ? JSON.stringify(object.tags) : null,
        JSON.stringify(object),
        object.createdAt,
        object.updatedAt,
      ]
    );
  }

  async deleteObject(id: string): Promise<boolean> {
    const res = await this.run("DELETE FROM geocore_objects WHERE id = ?", [id]);
    return res.changes > 0;
  }

  // Entities
  async getEntity(id: string): Promise<KnowledgeEntity | null> {
    const rows = await this.query<EntityRow>(
      "SELECT * FROM geocore_entities WHERE id = ? LIMIT 1",
      [id]
    );
    if (!rows || rows.length === 0) return null;
    const r = rows[0];
    const data = r.data_json ? JSON.parse(r.data_json) : {};
    return {
      id: r.id,
      type: r.type,
      canonicalName: r.canonical_name,
      definition: r.definition,
      language: r.language,
      status: r.status,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      ...data,
    };
  }

  async listEntities(filter?: EntityQueryFilter): Promise<KnowledgeEntity[]> {
    let sql = "SELECT * FROM geocore_entities WHERE 1=1";
    const params: SqlParam[] = [];
    if (filter?.type) {
      sql += " AND type = ?";
      params.push(filter.type);
    }
    if (filter?.language) {
      sql += " AND language = ?";
      params.push(filter.language);
    }
    if (filter?.status) {
      sql += " AND status = ?";
      params.push(filter.status);
    }
    sql += this.orderById;
    const limit = toPageBound(filter?.limit);
    if (limit !== undefined) {
      sql += " LIMIT ?";
      params.push(limit);
    }
    const rows = await this.query<EntityRow>(sql, params);
    return rows.map((r) => ({
      id: r.id,
      type: r.type,
      canonicalName: r.canonical_name,
      definition: r.definition,
      language: r.language,
      status: r.status,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      ...(r.data_json ? JSON.parse(r.data_json) : {}),
    }));
  }

  async saveEntity(entity: KnowledgeEntity): Promise<void> {
    await this.run(
      buildUpsert("geocore_entities", ["id", "type", "canonical_name", "definition", "language", "status", "data_json", "created_at", "updated_at"]),
      [
        entity.id,
        entity.type,
        entity.canonicalName,
        entity.definition,
        entity.language,
        entity.status,
        JSON.stringify(entity),
        entity.createdAt,
        entity.updatedAt,
      ]
    );
  }

  async deleteEntity(id: string): Promise<boolean> {
    const res = await this.run("DELETE FROM geocore_entities WHERE id = ?", [id]);
    return res.changes > 0;
  }

  // Citations & Sources
  async getCitation(id: string): Promise<KnowledgeCitation | null> {
    const rows = await this.query<DataJsonRow>("SELECT * FROM geocore_citations WHERE id = ? LIMIT 1", [id]);
    if (!rows || rows.length === 0) return null;
    const r = rows[0];
    return r.data_json ? JSON.parse(r.data_json) : null;
  }

  async listCitations(filter?: CitationQueryFilter): Promise<KnowledgeCitation[]> {
    let sql = "SELECT * FROM geocore_citations WHERE 1=1";
    const params: SqlParam[] = [];
    if (filter?.targetId) {
      sql += " AND target_id = ?";
      params.push(filter.targetId);
    }
    if (filter?.sourceId) {
      sql += " AND source_id = ?";
      params.push(filter.sourceId);
    }
    if (filter?.purpose) {
      sql += " AND purpose = ?";
      params.push(filter.purpose);
    }
    if (filter?.status) {
      sql += " AND status = ?";
      params.push(filter.status);
    }
    sql += this.orderById;
    const rows = await this.query<DataJsonRow>(sql, params);
    return rows.map((r) => (r.data_json ? JSON.parse(r.data_json) : null)).filter(Boolean);
  }

  async saveCitation(citation: KnowledgeCitation): Promise<void> {
    await this.run(
      buildUpsert("geocore_citations", ["id", "source_id", "target_id", "purpose", "status", "confidence", "quote", "paraphrase", "data_json", "created_at", "updated_at"]),
      [
        citation.id,
        citation.sourceId,
        citation.targetId,
        citation.purpose,
        citation.status,
        citation.confidence || null,
        citation.quote || null,
        citation.paraphrase || null,
        JSON.stringify(citation),
        citation.createdAt,
        citation.updatedAt,
      ]
    );
  }

  async deleteCitation(id: string): Promise<boolean> {
    const res = await this.run("DELETE FROM geocore_citations WHERE id = ?", [id]);
    return res.changes > 0;
  }

  async getSource(id: string): Promise<KnowledgeSource | null> {
    const rows = await this.query<DataJsonRow>("SELECT * FROM geocore_sources WHERE id = ? LIMIT 1", [id]);
    if (!rows || rows.length === 0) return null;
    return rows[0].data_json ? JSON.parse(rows[0].data_json) : null;
  }

  async listSources(): Promise<KnowledgeSource[]> {
    const rows = await this.query<DataJsonRow>(`SELECT * FROM geocore_sources${this.orderById}`);
    return rows.map((r) => (r.data_json ? JSON.parse(r.data_json) : null)).filter(Boolean);
  }

  async saveSource(source: KnowledgeSource): Promise<void> {
    await this.run(
      buildUpsert("geocore_sources", ["id", "type", "title", "status", "trust_level", "url", "data_json", "created_at", "updated_at"]),
      [
        source.id,
        source.type,
        source.title,
        source.status,
        source.trustLevel || null,
        source.url || null,
        JSON.stringify(source),
        source.createdAt,
        source.updatedAt,
      ]
    );
  }

  async deleteSource(id: string): Promise<boolean> {
    const res = await this.run("DELETE FROM geocore_sources WHERE id = ?", [id]);
    return res.changes > 0;
  }

  // Media
  async getMedia(id: string): Promise<MediaAsset | null> {
    const rows = await this.query<DataJsonRow>("SELECT * FROM geocore_media WHERE id = ? LIMIT 1", [id]);
    if (!rows || rows.length === 0) return null;
    return rows[0].data_json ? JSON.parse(rows[0].data_json) : null;
  }

  async listMedia(filter?: MediaAssetQueryFilter): Promise<MediaAsset[]> {
    let sql = "SELECT * FROM geocore_media WHERE 1=1";
    const params: SqlParam[] = [];
    if (filter?.type) {
      sql += " AND type = ?";
      params.push(filter.type);
    }
    if (filter?.visibility) {
      sql += " AND visibility = ?";
      params.push(filter.visibility);
    }
    if (filter?.status) {
      sql += " AND status = ?";
      params.push(filter.status);
    }
    sql += this.orderById;
    const rows = await this.query<DataJsonRow>(sql, params);
    return rows
      .map((r) => (r.data_json ? JSON.parse(r.data_json) : null))
      .filter((m) => m && matchesMediaContent(m, filter));
  }

  async saveMedia(media: MediaAsset): Promise<void> {
    await this.run(
      buildUpsert("geocore_media", ["id", "type", "title", "status", "visibility", "source", "data_json", "created_at", "updated_at"]),
      [
        media.id,
        media.type,
        media.title,
        media.status,
        media.visibility,
        media.source,
        JSON.stringify(media),
        media.createdAt,
        media.updatedAt,
      ]
    );
  }

  async deleteMedia(id: string): Promise<boolean> {
    const res = await this.run("DELETE FROM geocore_media WHERE id = ?", [id]);
    return res.changes > 0;
  }

  // Relationships
  async getRelationships(nodeId?: string): Promise<KnowledgeRelationship[]> {
    let sql = "SELECT * FROM geocore_relationships";
    const params: SqlParam[] = [];
    if (nodeId) {
      sql += " WHERE source_id = ? OR target_id = ?";
      params.push(nodeId, nodeId);
    }
    sql += this.orderById;
    const rows = await this.query<RelationshipRow>(sql, params);
    return rows.map(rowToRelationship);
  }

  async saveRelationship(relationship: KnowledgeRelationship): Promise<void> {
    await this.run(
      buildUpsert("geocore_relationships", ["id", "source_id", "target_id", "type", "strength", "data_json", "created_at", "updated_at"]),
      [
        relationship.id,
        relationship.sourceId,
        relationship.targetId,
        relationship.type,
        relationship.strength,
        JSON.stringify(relationship),
        relationship.createdAt,
        relationship.updatedAt,
      ]
    );
  }

  async deleteRelationship(id: string): Promise<boolean> {
    const res = await this.run("DELETE FROM geocore_relationships WHERE id = ?", [id]);
    return res.changes > 0;
  }

  // Collections, Taxonomy & Glossary
  async getCollection(id: string): Promise<KnowledgeCollection | null> {
    return this.getRecord<KnowledgeCollection>("geocore_collections", id);
  }

  async listCollections(): Promise<KnowledgeCollection[]> {
    return this.listRecords<KnowledgeCollection>("geocore_collections");
  }

  async saveCollection(collection: KnowledgeCollection): Promise<void> {
    await this.saveRecord("geocore_collections", collection);
  }

  async deleteCollection(id: string): Promise<boolean> {
    return this.deleteRecord("geocore_collections", id);
  }

  async getTaxonomyTerm(id: string): Promise<TaxonomyTerm | null> {
    return this.getRecord<TaxonomyTerm>("geocore_taxonomy_terms", id);
  }

  async listTaxonomyTerms(): Promise<TaxonomyTerm[]> {
    return this.listRecords<TaxonomyTerm>("geocore_taxonomy_terms");
  }

  async saveTaxonomyTerm(term: TaxonomyTerm): Promise<void> {
    await this.saveRecord("geocore_taxonomy_terms", term);
  }

  async deleteTaxonomyTerm(id: string): Promise<boolean> {
    return this.deleteRecord("geocore_taxonomy_terms", id);
  }

  async getGlossaryEntry(id: string): Promise<GlossaryEntry | null> {
    return this.getRecord<GlossaryEntry>("geocore_glossary_entries", id);
  }

  async listGlossaryEntries(): Promise<GlossaryEntry[]> {
    return this.listRecords<GlossaryEntry>("geocore_glossary_entries");
  }

  async saveGlossaryEntry(entry: GlossaryEntry): Promise<void> {
    await this.saveRecord("geocore_glossary_entries", entry);
  }

  async deleteGlossaryEntry(id: string): Promise<boolean> {
    return this.deleteRecord("geocore_glossary_entries", id);
  }

  // Import / Export
  async importDataset(dataset: KnowledgeDataset): Promise<{ importedObjects: number; importedEntities: number }> {
    if (this.transaction) return this.transaction((tx) => tx.importDataset(dataset));

    for (const o of dataset.objects || []) await this.saveObject(o);
    for (const e of dataset.entities || []) await this.saveEntity(e);
    for (const c of dataset.citations || []) await this.saveCitation(c);
    for (const s of dataset.sources || []) await this.saveSource(s);
    for (const m of dataset.media || []) await this.saveMedia(m);
    for (const r of dataset.relationships || []) await this.saveRelationship(r);
    for (const c of dataset.collections || []) await this.saveCollection(c);
    for (const t of dataset.taxonomyTerms || []) await this.saveTaxonomyTerm(t);
    for (const g of dataset.glossaryEntries || []) await this.saveGlossaryEntry(g);

    return {
      importedObjects: dataset.objects?.length || 0,
      importedEntities: dataset.entities?.length || 0,
    };
  }

  async exportDataset(id: string, name = "Exported SQL Dataset"): Promise<KnowledgeDataset> {
    const [
      objects, entities, relationships, sources, citations, media, collections, taxonomyTerms, glossaryEntries,
    ] = await Promise.all([
      this.listObjects(),
      this.listEntities(),
      this.getRelationships(),
      this.listSources(),
      this.listCitations(),
      this.listMedia(),
      this.listCollections(),
      this.listTaxonomyTerms(),
      this.listGlossaryEntries(),
    ]);

    return {
      id,
      name,
      objects,
      entities,
      relationships,
      collections,
      taxonomyTerms,
      glossaryEntries,
      sources,
      citations,
      media,
      loadedAt: new Date().toISOString(),
      diagnostics: [],
    };
  }
}
