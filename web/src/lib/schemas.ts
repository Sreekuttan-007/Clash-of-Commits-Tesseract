import { isAddress, type Address } from "viem";
import { z } from "zod";

/**
 * Runtime schemas for everything the web app reads from outside its own bundle: the deployment
 * file `npm run dev` writes, and the relayer's JSON responses. A wrong or stale file fails here
 * with a clear message instead of as an undefined field deep in the UI.
 */

/** A checksummed or lowercase 20-byte address, typed as viem's `Address`. */
const AddressSchema = z.custom<Address>((v) => typeof v === "string" && isAddress(v), "not an Ethereum address");

export const DeploymentSchema = z.object({
  chainId: z.number().int().positive(),
  deployBlock: z.number().int().nonnegative(),
  rpcUrl: z.url(),
  relayerUrl: z.url(),
  demoMode: z.boolean(),
  explorerUrl: z.url().optional(),
  accounts: z.array(z.object({ label: z.string().min(1), address: AddressSchema, project: z.string().optional() })),
  registry: AddressSchema,
  vault: AddressSchema,
  trampoline: AddressSchema,
  adapter: AddressSchema,
  engine: AddressSchema,
  releaseSeverityCondition: AddressSchema,
  maintainerApprovalCondition: AddressSchema,
  blastRadius: AddressSchema,
});

export const DeliveryRowSchema = z.object({
  deliveryId: z.string(),
  eventName: z.string(),
  status: z.enum(["pending", "processing", "done", "ignored", "failed"]),
  detail: z.string().nullable(),
});

export const DeliveriesResponseSchema = z.object({ deliveries: z.array(DeliveryRowSchema) });

export const ExplainResponseSchema = z.object({ text: z.string().optional() });
