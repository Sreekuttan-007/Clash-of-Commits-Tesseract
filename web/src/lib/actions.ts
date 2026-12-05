import { type Commitment, Status, isLive } from "./domain";

/** What the actions depend on about the connected account (see `useViewer`). */
export interface Viewer {
  isFunder: (c: Commitment) => boolean;
  canApproveSubscription: (c: Commitment) => boolean;
}

const MS_PER_SECOND = 1000;

/** Which actions the connected account may take on a commitment right now. Pure, so it is easy to test. */
export function availableActions(c: Commitment, viewer: Viewer, nowMs = Date.now()) {
  const expired = c.expiry * MS_PER_SECOND <= nowMs;
  const funder = viewer.isFunder(c);
  return {
    approveSubscription: c.status === Status.PendingApproval && viewer.canApproveSubscription(c),
    submitPr: c.status === Status.Triggered && !expired,
    review: c.status === Status.Submitted,
    cancel: funder && (c.status === Status.PendingApproval || c.status === Status.Open),
    refund: funder && isLive(c.status) && expired,
  };
}
