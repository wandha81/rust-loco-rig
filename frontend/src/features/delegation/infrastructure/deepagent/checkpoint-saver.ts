import "server-only";
import { and, desc, eq, lt } from "drizzle-orm";
import type { RunnableConfig } from "@langchain/core/runnables";
import {
  BaseCheckpointSaver,
  WRITES_IDX_MAP,
  type Checkpoint,
  type CheckpointListOptions,
  type CheckpointMetadata,
  type CheckpointTuple,
  type PendingWrite,
  type SerializerProtocol,
} from "@langchain/langgraph-checkpoint";
import { db } from "@/platform/db/client";
import { deepagentCheckpoints, deepagentCheckpointWrites } from "@/platform/db/schema/index";
import { withSqliteBusyRetry } from "@/platform/db/retry-sqlite";
import {
  authorizeDeepAgentRunBinding,
  type DeepAgentRunBinding,
  type DeepAgentRunPrincipal,
} from "./run-bindings";

import { compareWriteRows, decodeTyped, encodeTyped, MAX_CHECKPOINT_BYTES } from "./checkpoint-encoding";

export class LibSQLCheckpointSaver extends BaseCheckpointSaver {
  constructor(serde?: SerializerProtocol) {
    super(serde);
  }

  async getTuple(config: RunnableConfig): Promise<CheckpointTuple | undefined> {
    const threadId = config.configurable?.thread_id as string | undefined;
    if (!threadId) return undefined;
    const checkpointNs = (config.configurable?.checkpoint_ns as string | undefined) ?? "";
    const checkpointId = config.configurable?.checkpoint_id as string | undefined;

    const rows = checkpointId
      ? await db
          .select()
          .from(deepagentCheckpoints)
          .where(
            and(
              eq(deepagentCheckpoints.threadId, threadId),
              eq(deepagentCheckpoints.checkpointNs, checkpointNs),
              eq(deepagentCheckpoints.checkpointId, checkpointId),
            ),
          )
          .limit(1)
      : await db
          .select()
          .from(deepagentCheckpoints)
          .where(
            and(
              eq(deepagentCheckpoints.threadId, threadId),
              eq(deepagentCheckpoints.checkpointNs, checkpointNs),
            ),
          )
          .orderBy(desc(deepagentCheckpoints.createdAt), desc(deepagentCheckpoints.checkpointId))
          .limit(1);

    const row = rows[0];
    if (!row) return undefined;

    const cpTyped = decodeTyped(row.checkpointJson);
    const metaTyped = decodeTyped(row.metadataJson);
    const checkpoint = (await this.serde.loadsTyped(cpTyped.type, cpTyped.bytes)) as Checkpoint;
    const metadata = (await this.serde.loadsTyped(metaTyped.type, metaTyped.bytes)) as CheckpointMetadata;

    const writeRows = await db
      .select()
      .from(deepagentCheckpointWrites)
      .where(
        and(
          eq(deepagentCheckpointWrites.threadId, threadId),
          eq(deepagentCheckpointWrites.checkpointNs, checkpointNs),
          eq(deepagentCheckpointWrites.checkpointId, row.checkpointId),
        ),
      );

    const sortedWriteRows = [...writeRows].sort(compareWriteRows);

    const pendingWrites = await Promise.all(
      sortedWriteRows.map(async (w) => {
        const valTyped = decodeTyped(w.valueJson);
        const value = await this.serde.loadsTyped(valTyped.type, valTyped.bytes);
        return [w.taskId, w.channel, value] as [string, string, unknown];
      }),
    );

    return {
      config: {
        configurable: {
          thread_id: row.threadId,
          checkpoint_ns: row.checkpointNs,
          checkpoint_id: row.checkpointId,
        },
      },
      checkpoint,
      metadata,
      parentConfig: row.parentCheckpointId
        ? {
            configurable: {
              thread_id: row.threadId,
              checkpoint_ns: row.checkpointNs,
              checkpoint_id: row.parentCheckpointId,
            },
          }
        : undefined,
      pendingWrites,
    };
  }

  async *list(config: RunnableConfig, options?: CheckpointListOptions): AsyncGenerator<CheckpointTuple> {
    const threadId = config.configurable?.thread_id as string | undefined;
    if (!threadId) return;
    const checkpointNs = (config.configurable?.checkpoint_ns as string | undefined) ?? "";
    const limit = options?.limit ?? 20;
    const beforeId = options?.before?.configurable?.checkpoint_id as string | undefined;
    const filter = options?.filter;

    const conditions = [
      eq(deepagentCheckpoints.threadId, threadId),
      eq(deepagentCheckpoints.checkpointNs, checkpointNs),
    ];
    if (beforeId) {
      conditions.push(lt(deepagentCheckpoints.checkpointId, beforeId));
    }

    const rows = await db
      .select()
      .from(deepagentCheckpoints)
      .where(and(...conditions))
      .orderBy(desc(deepagentCheckpoints.createdAt), desc(deepagentCheckpoints.checkpointId));

    let yielded = 0;
    for (const row of rows) {
      if (yielded >= limit) break;

      const cpTyped = decodeTyped(row.checkpointJson);
      const metaTyped = decodeTyped(row.metadataJson);
      const checkpoint = (await this.serde.loadsTyped(cpTyped.type, cpTyped.bytes)) as Checkpoint;
      const metadata = (await this.serde.loadsTyped(metaTyped.type, metaTyped.bytes)) as CheckpointMetadata;

      if (filter) {
        const metaObj = metadata as Record<string, unknown> | undefined;
        const matches = Object.entries(filter).every(([k, v]) => metaObj?.[k] === v);
        if (!matches) continue;
      }

      const writeRows = await db
        .select()
        .from(deepagentCheckpointWrites)
        .where(
          and(
            eq(deepagentCheckpointWrites.threadId, row.threadId),
            eq(deepagentCheckpointWrites.checkpointNs, row.checkpointNs),
            eq(deepagentCheckpointWrites.checkpointId, row.checkpointId),
          ),
        );

      const sortedWriteRows = [...writeRows].sort(compareWriteRows);

      const pendingWrites = await Promise.all(
        sortedWriteRows.map(async (w) => {
          const valTyped = decodeTyped(w.valueJson);
          const value = await this.serde.loadsTyped(valTyped.type, valTyped.bytes);
          return [w.taskId, w.channel, value] as [string, string, unknown];
        }),
      );

      yielded += 1;
      yield {
        config: {
          configurable: {
            thread_id: row.threadId,
            checkpoint_ns: row.checkpointNs,
            checkpoint_id: row.checkpointId,
          },
        },
        checkpoint,
        metadata,
        parentConfig: row.parentCheckpointId
          ? {
              configurable: {
                thread_id: row.threadId,
                checkpoint_ns: row.checkpointNs,
                checkpoint_id: row.parentCheckpointId,
              },
            }
          : undefined,
        pendingWrites,
      };
    }
  }

  async put(
    config: RunnableConfig,
    checkpoint: Checkpoint,
    metadata: CheckpointMetadata,
  ): Promise<RunnableConfig> {
    const threadId = config.configurable?.thread_id as string | undefined;
    if (!threadId) {
      throw new Error("LibSQLCheckpointSaver.put requires configurable.thread_id");
    }
    const checkpointNs = (config.configurable?.checkpoint_ns as string | undefined) ?? "";
    const parentCheckpointId = (config.configurable?.checkpoint_id as string | undefined) ?? null;

    const [cpType, cpBytes] = await this.serde.dumpsTyped(checkpoint);
    const [metaType, metaBytes] = await this.serde.dumpsTyped(metadata);

    const checkpointJson = encodeTyped(cpType, cpBytes);
    const metadataJson = encodeTyped(metaType, metaBytes);

    if (Buffer.byteLength(checkpointJson, "utf8") + Buffer.byteLength(metadataJson, "utf8") > MAX_CHECKPOINT_BYTES) {
      throw new Error(`Checkpoint payload exceeds MAX_CHECKPOINT_BYTES (${MAX_CHECKPOINT_BYTES})`);
    }

    await withSqliteBusyRetry(() => db
      .insert(deepagentCheckpoints)
      .values({
        threadId,
        checkpointNs,
        checkpointId: checkpoint.id,
        parentCheckpointId,
        type: cpType,
        checkpointJson,
        metadataJson,
      })
      .onConflictDoUpdate({
        target: [deepagentCheckpoints.threadId, deepagentCheckpoints.checkpointNs, deepagentCheckpoints.checkpointId],
        set: {
          parentCheckpointId,
          type: cpType,
          checkpointJson,
          metadataJson,
        },
      }));

    return {
      configurable: {
        thread_id: threadId,
        checkpoint_ns: checkpointNs,
        checkpoint_id: checkpoint.id,
      },
    };
  }

  async putWrites(config: RunnableConfig, writes: PendingWrite[], taskId: string, _taskPath?: string): Promise<void> {
    const threadId = config.configurable?.thread_id as string | undefined;
    const checkpointId = config.configurable?.checkpoint_id as string | undefined;
    if (!threadId || !checkpointId) {
      throw new Error("LibSQLCheckpointSaver.putWrites requires thread_id and checkpoint_id");
    }
    const checkpointNs = (config.configurable?.checkpoint_ns as string | undefined) ?? "";

    for (let idx = 0; idx < writes.length; idx++) {
      const [channel, value] = writes[idx];
      const channelName = String(channel);
      const writeIdx = WRITES_IDX_MAP[channelName] ?? idx;
      const [valType, valBytes] = await this.serde.dumpsTyped(value);
      const valueJson = encodeTyped(valType, valBytes);

      const baseInsert = db
        .insert(deepagentCheckpointWrites)
        .values({
          threadId,
          checkpointNs,
          checkpointId,
          taskId,
          idx: writeIdx,
          channel: channelName,
          type: valType,
          valueJson,
        });

      const target = [
        deepagentCheckpointWrites.threadId,
        deepagentCheckpointWrites.checkpointNs,
        deepagentCheckpointWrites.checkpointId,
        deepagentCheckpointWrites.taskId,
        deepagentCheckpointWrites.idx,
      ];

      await withSqliteBusyRetry(() =>
        writeIdx >= 0
          ? baseInsert.onConflictDoNothing({ target })
          : baseInsert.onConflictDoUpdate({
              target,
              set: {
                channel: channelName,
                type: valType,
                valueJson,
              },
            }),
      );
    }
  }

  async deleteThread(threadId: string): Promise<void> {
    await withSqliteBusyRetry(() =>
      db.transaction(async (tx) => {
        await tx.delete(deepagentCheckpointWrites).where(eq(deepagentCheckpointWrites.threadId, threadId));
        await tx.delete(deepagentCheckpoints).where(eq(deepagentCheckpoints.threadId, threadId));
      }),
    );
  }
}

