import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { autoIncrementId, currentTimestampMs } from "./common";

/**
 * Visual workflow definitions for `/workflow`.
 *
 * `graph_json` is the validated `WorkflowGraph` document (nodes, edges and their saved
 * positions) exported and imported as a JSON file. Templates are seeded with a stable
 * `slug`; custom and imported definitions keep `slug` NULL. Rows are editable by staff and
 * are deliberately separate from every governance ledger — this is a documentation surface,
 * never an executor.
 */
export const workflowDefinitions = sqliteTable(
  "workflow_definitions",
  {
    id: autoIncrementId(),
    slug: text("slug").unique(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    category: text("category").notNull().default("Custom"),
    graphJson: text("graph_json").notNull().default('{"nodes":[],"edges":[]}'),
    isTemplate: integer("is_template", { mode: "boolean" }).notNull().default(false),
    createdAt: currentTimestampMs("created_at"),
    updatedAt: currentTimestampMs("updated_at"),
  },
  (t) => [index("workflow_definitions_category_idx").on(t.category, t.name)],
);

/**
 * Saved Mermaid sources from `/visual-guide`.
 *
 * A row is a user-authored chart: the library can load it, the editor can revise it, and
 * saving updates the same row. It is plain documentation text, never executed.
 */
export const mermaidDiagrams = sqliteTable(
  "mermaid_diagrams",
  {
    id: autoIncrementId(),
    title: text("title").notNull(),
    caption: text("caption").notNull().default(""),
    source: text("source").notNull(),
    createdAt: currentTimestampMs("created_at"),
    updatedAt: currentTimestampMs("updated_at"),
  },
  (t) => [index("mermaid_diagrams_updated_idx").on(t.updatedAt)],
);
