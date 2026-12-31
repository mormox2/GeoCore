export type RawKnowledgeInputType =
  | "knowledge-object"
  | "markdown"
  | "entity"
  | "collection"
  | "taxonomy-term"
  | "glossary-entry"
  | "citation"
  | "source"
  | "media"
  | "relationship";

export type RawKnowledgeInput = {
  id?: string;
  type: RawKnowledgeInputType;
  sourcePath?: string;
  content: unknown;
  /**
   * Fields the source file has beside `content` and that the engine does not read. They are only
   * used by `loadKnowledgeDataset`, which refuses the input when one of them looks like it hides
   * the content (`visibility`, `status`, `private`...). Items of one list share the same object.
   */
  outerFields?: Record<string, unknown>;
};

export type LoadKnowledgeInput = {
  id: string;
  name: string;
  inputs: RawKnowledgeInput[];
};
