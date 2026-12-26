import "server-only";
import type { RunnableConfig } from "@langchain/core/runnables";
import {
  BaseCheckpointSaver,
  type Checkpoint,
  type CheckpointListOptions,
  type CheckpointMetadata,
  type CheckpointTuple,
  type PendingWrite,
  type SerializerProtocol,
} from "@langchain/langgraph-checkpoint";
import { sameRunBinding } from "./checkpoint-encoding";
import { LibSQLCheckpointSaver } from "./checkpoint-saver";
import {
  authorizeDeepAgentRunBinding,
  type DeepAgentRunBinding,
  type DeepAgentRunPrincipal,
} from "./run-bindings";

/**
 * Report-runtime checkpointer wrapper (extracted from
 * `checkpoint-saver.ts`); every public load/list/write verifies the
 * live server-owned run binding before touching checkpoint rows.
 */

export class OwnerBoundCheckpointSaver extends BaseCheckpointSaver {
  private readonly inner: LibSQLCheckpointSaver;
  private readonly binding: DeepAgentRunBinding;
  private readonly principal: DeepAgentRunPrincipal;

  constructor(binding: DeepAgentRunBinding, principal: DeepAgentRunPrincipal, serde?: SerializerProtocol) {
    super(serde);
    if (!binding?.runId || !binding.threadId
      || !Number.isSafeInteger(binding.projectId)
      || !Number.isSafeInteger(binding.principalUserId)
      || !Number.isSafeInteger(binding.principalAgentId)
      || !Number.isSafeInteger(binding.ctoAgentId)
      || !principal
      || !Number.isSafeInteger(principal.userId)
      || !Number.isSafeInteger(principal.agentId)
      || principal.userId !== binding.principalUserId
      || principal.agentId !== binding.principalAgentId) {
      throw new TypeError("OwnerBoundCheckpointSaver requires a server-resolved run binding and principal.");
    }
    this.binding = binding;
    this.principal = principal;
    this.inner = new LibSQLCheckpointSaver(serde);
  }

  private async assertBoundThread(threadId: string | undefined): Promise<void> {
    if (!threadId) throw new Error("Checkpoint thread is missing for this report run.");
    if (threadId !== this.binding.threadId) throw new Error("Checkpoint thread is not authorized for this report run.");
    const current = await authorizeDeepAgentRunBinding({ runId: this.binding.runId, principal: this.principal });
    if (!current || !sameRunBinding(current, this.binding)) {
      throw new Error("Checkpoint binding is not authorized for this report run anymore.");
    }
  }

  async getTuple(config: RunnableConfig): Promise<CheckpointTuple | undefined> {
    const threadId = config.configurable?.thread_id as string | undefined;
    await this.assertBoundThread(threadId);
    return this.inner.getTuple(config);
  }

  async *list(config: RunnableConfig, options?: CheckpointListOptions): AsyncGenerator<CheckpointTuple> {
    const threadId = config.configurable?.thread_id as string | undefined;
    await this.assertBoundThread(threadId);
    yield* this.inner.list(config, options);
  }

  async put(
    config: RunnableConfig,
    checkpoint: Checkpoint,
    metadata: CheckpointMetadata,
  ): Promise<RunnableConfig> {
    const threadId = config.configurable?.thread_id as string | undefined;
    await this.assertBoundThread(threadId);
    return this.inner.put(config, checkpoint, metadata);
  }

  async putWrites(config: RunnableConfig, writes: PendingWrite[], taskId: string): Promise<void> {
    const threadId = config.configurable?.thread_id as string | undefined;
    await this.assertBoundThread(threadId);
    return this.inner.putWrites(config, writes, taskId);
  }

  async deleteThread(threadId: string): Promise<void> {
    await this.assertBoundThread(threadId);
    return this.inner.deleteThread(threadId);
  }
}
