import { useState } from "react";
import { formatEther, keccak256, toBytes, zeroAddress } from "viem";
import { addresses, publicClient, relayerUrl, roles, walletFor, type Role } from "./chain";
import { commitmentEngineAbi } from "./generated/abis";
import { Graph } from "./Graph";
import { STATUS, useEcosystem, type Commitment } from "./useEcosystem";

export function App() {
  const { projects, commitments, error, refresh } = useEcosystem();
  const [message, setMessage] = useState("Ready.");
  const [busy, setBusy] = useState(false);
  const nameOf = (id: string) => projects.find((p) => p.id === id)?.name ?? id.slice(0, 10);
  const roleFor = (c: Commitment): Role => (nameOf(c.projectId).endsWith("project-c") ? "projectC" : "projectB");

  async function run(label: string, task: () => Promise<unknown>) {
    setBusy(true);
    setMessage(`${label}...`);
    try {
      await task();
      setMessage(`${label}: done.`);
    } catch (e) {
      setMessage(`${label} failed: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`);
    } finally {
      setBusy(false);
      await refresh();
    }
  }

  async function send(role: Role, functionName: "submitFix" | "approveFix" | "withdraw", args: readonly unknown[]) {
    const wallet = walletFor(role);
    const { request } = await publicClient.simulateContract({
      account: wallet.account, address: addresses!.engine, abi: commitmentEngineAbi, functionName, args,
    } as never);
    const hash = await wallet.writeContract(request as never);
    await publicClient.waitForTransactionReceipt({ hash });
  }

  async function release() {
    const res = await fetch(`${relayerUrl}/demo/release`, { method: "POST", body: JSON.stringify({}) });
    const body = await res.json();
    if (!res.ok) throw new Error(body.error);
  }

  return (
    <main>
      <header>
        <h1>Chain of Consequences</h1>
        <p>WHEN upstream changes, IF conditions hold, THEN escrow pays.</p>
      </header>
      <div className="actions">
        <button disabled={busy} onClick={() => run("Critical release of lib-a", release)}>Publish critical release of lib-a</button>
        <button disabled={busy || !roles.contributor} onClick={() => run("Contributor withdraw", () => send("contributor", "withdraw", []))}>Contributor: withdraw</button>
        <button disabled={busy || !roles.libA} onClick={() => run("lib-a withdraw", () => send("libA", "withdraw", []))}>lib-a: withdraw grants</button>
      </div>
      <p role="status" aria-live="polite">{message}</p>
      {error && <p role="alert">{error}</p>}
      <Graph projects={projects} commitments={commitments} />
      <table>
        <caption>Commitments</caption>
        <thead><tr><th>#</th><th>Project</th><th>When</th><th>Then</th><th>Status</th><th>Action</th></tr></thead>
        <tbody>
          {commitments.map((c) => (
            <tr key={c.id}>
              <td>{c.id}</td>
              <td>{nameOf(c.projectId)}</td>
              <td>{c.trigger === 0 ? `${nameOf(c.source)} releases` : `#${BigInt(c.source)} pays out`}</td>
              <td>{c.action === 0 ? "Bounty" : "Grant"} {formatEther(c.amount)} ETH{c.beneficiary !== zeroAddress && ` to ${c.beneficiary.slice(0, 8)}`}</td>
              <td>{STATUS[c.status]}</td>
              <td>
                {c.status === 1 && (
                  <button disabled={busy} onClick={() => run(`Submit fix for #${c.id}`, () => send("contributor", "submitFix", [BigInt(c.id), keccak256(toBytes(`pr:${c.id}`))]))}>Contributor: submit PR</button>
                )}
                {c.status === 2 && (
                  <button disabled={busy} onClick={() => run(`Approve #${c.id}`, () => send(roleFor(c), "approveFix", [BigInt(c.id)]))}>Maintainer: approve</button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}
