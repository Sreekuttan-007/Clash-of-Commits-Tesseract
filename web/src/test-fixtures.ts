import type { Commitment, Ecosystem, Project } from "@/lib/domain";
import { ActionKind, EventKind, Severity, Status, TriggerKind, projectIdOf } from "@/lib/domain";

export const LIB_A = projectIdOf("acme/lib-a");
export const PROJECT_B = projectIdOf("acme/project-b");
export const PROJECT_C = projectIdOf("acme/project-c");
const MAINTAINER = "0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65" as const;

export const projects: Project[] = [
  { id: LIB_A, name: "acme/lib-a", repoId: 1001n, maintainers: ["0x90F79bf6EB2c4f870365E785982E1f101E93b906"] },
  { id: PROJECT_B, name: "acme/project-b", repoId: 1002n, maintainers: [MAINTAINER] },
  { id: PROJECT_C, name: "acme/project-c", repoId: 1003n, maintainers: ["0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc"] },
];

const commitment = (over: Partial<Commitment> = {}): Commitment => ({
  id: 0,
  projectId: PROJECT_B,
  funder: MAINTAINER,
  trigger: TriggerKind.UpstreamEvent,
  source: LIB_A,
  parentId: null,
  action: ActionKind.Bounty,
  status: Status.Open,
  amount: 10n ** 18n,
  escrow: 10n ** 18n,
  beneficiary: "0x0000000000000000000000000000000000000000",
  payee: `0x${"00".repeat(32)}`,
  expiry: 2_000_000_000,
  createdAt: 1_700_000_000,
  eventKind: EventKind.Release,
  minSeverity: Severity.Major,
  ...over,
});

export const ecosystem: Ecosystem = {
  projects,
  dependencies: [
    { downstream: PROJECT_B, upstream: LIB_A },
    { downstream: PROJECT_C, upstream: LIB_A },
  ],
  commitments: [
    commitment(),
    commitment({
      id: 1,
      projectId: PROJECT_C,
      trigger: TriggerKind.CommitmentExecuted,
      parentId: 0,
      source: `0x${"00".repeat(31)}00`,
    }),
  ],
};
