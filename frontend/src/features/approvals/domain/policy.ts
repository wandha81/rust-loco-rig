/** Stable input to the legacy audience digest, without environment or cryptographic access. */
export function approvalAudienceAddress(address: string): string {
  return `tool-approver:${address.trim().toLowerCase()}`;
}
