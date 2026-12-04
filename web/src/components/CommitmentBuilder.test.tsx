import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ecosystem, LIB_A, PROJECT_B, projects } from "@/test-fixtures";
import { CommitmentBuilder, type CommitmentBuilderProps } from "./CommitmentBuilder";

const CONDITION = "0x2279B7A0a67DB372996a5FaB50D91eAA73d2eBe6" as const;

function setup(over: Partial<CommitmentBuilderProps> = {}) {
  const onSubmit = vi.fn();
  render(
    <CommitmentBuilder
      projects={projects}
      commitments={ecosystem.commitments}
      maintainedProjects={projects.filter((p) => p.id === PROJECT_B)}
      dependenciesOf={(id) => (id === PROJECT_B ? projects.filter((p) => p.id === LIB_A) : [])}
      conditionAddress={CONDITION}
      onSubmit={onSubmit}
      {...over}
    />,
  );
  return { onSubmit, user: userEvent.setup() };
}

describe("CommitmentBuilder", () => {
  it("previews the sentence in plain English", () => {
    setup();
    const preview = screen.getByTestId("sentence-preview");
    expect(preview).toHaveTextContent("WHEN lib-a publishes a Major release or worse");
    expect(preview).toHaveTextContent("THEN open a 1 ETH migration bounty");
  });

  it("updates the preview as the sentence is edited", async () => {
    const { user } = setup();
    await user.selectOptions(screen.getByLabelText("Minimum severity"), "Critical");
    await user.clear(screen.getByLabelText("Escrow amount in ETH"));
    await user.type(screen.getByLabelText("Escrow amount in ETH"), "2.5");

    const preview = screen.getByTestId("sentence-preview");
    expect(preview).toHaveTextContent("a Critical release");
    expect(preview).toHaveTextContent("2.5 ETH");
  });

  it("submits the exact contract call and escrow value", async () => {
    const { onSubmit, user } = setup();
    await user.click(screen.getByRole("button", { name: /sign and deposit escrow/i }));

    expect(onSubmit).toHaveBeenCalledTimes(1);
    const [params, value] = onSubmit.mock.calls[0] as [Record<string, unknown>, bigint];
    expect(value).toBe(10n ** 18n);
    expect(params).toMatchObject({ projectId: PROJECT_B, source: LIB_A, condition: CONDITION, action: 0 });
  });

  it("will not submit an invalid amount, and says why", async () => {
    const { onSubmit, user } = setup();
    await user.clear(screen.getByLabelText("Escrow amount in ETH"));
    await user.type(screen.getByLabelText("Escrow amount in ETH"), "0");

    expect(screen.getByRole("button", { name: /sign and deposit escrow/i })).toBeDisabled();
    expect(screen.getByRole("note")).toHaveTextContent(/amount greater than zero/i);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("explains that a non-maintainer cannot create commitments", () => {
    setup({ maintainedProjects: [] });
    expect(screen.getByRole("button", { name: /sign and deposit escrow/i })).toBeDisabled();
    expect(screen.getByText(/maintains no project/i)).toBeInTheDocument();
  });

  it("shows the extra fields a grant needs", async () => {
    const { user } = setup();
    await user.selectOptions(screen.getByLabelText("Action"), "pay a grant");
    expect(screen.getByLabelText("Funded project")).toBeInTheDocument();
    expect(screen.getByTestId("sentence-preview")).toHaveTextContent("maintainer of");
  });
});
