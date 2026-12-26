/** Client-safe projection contract for the approval channel-event audit view. */
export interface ApprovalChannelEventDTO {
  id: number;
  channel: string;
  surface: string;
  toolRequestId: string | null;
  approvalRequestId: number | null;
  remoteExecutionJobId: number | null;
  decision: string | null;
  outcome: string | null;
  httpStatus: number | null;
  method: string;
  path: string;
  requestHeaders: Record<string, string>;
  requestBody: string | null;
  responseStatus: number | null;
  responseHeaders: Record<string, string>;
  responseBody: string | null;
  bodyHash: string;
  bodyTruncated: boolean;
  createdAt: string;
}
