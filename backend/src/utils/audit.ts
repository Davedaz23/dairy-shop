import type { Prisma, PrismaClient } from "../generated/prisma/client.js";

export type DbLike = PrismaClient | Prisma.TransactionClient;

export async function recordAudit(
  client: DbLike,
  entry: {
    actorId?: string | null;
    action: string;
    entity: string;
    entityId?: string | null;
    details?: Prisma.InputJsonValue;
    ip?: string | null;
  },
) {
  await client.auditLog.create({
    data: {
      actorId: entry.actorId ?? null,
      action: entry.action,
      entity: entry.entity,
      entityId: entry.entityId ?? null,
      details: entry.details,
      ip: entry.ip ?? null,
    },
  });
}
