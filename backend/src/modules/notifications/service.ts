import { db } from "../../database/db.js";
import type { Prisma } from "../../generated/prisma/client.js";
import { callTelegram } from "../telegram/api.js";
import { getShopSettings } from "../settings/routes.js";

type Tx = Prisma.TransactionClient;

export async function queueNotification(
  tx: Tx,
  params: { dedupeKey: string; chatId: bigint; text: string },
) {
  await tx.notificationLog.createMany({
    data: [
      {
        dedupeKey: params.dedupeKey,
        chatId: params.chatId,
        text: params.text,
      },
    ],
    skipDuplicates: true,
  });
}

export async function notifyAdmins(
  tx: Tx,
  params: { dedupeKeyPrefix: string; text: string },
) {
  const settings = await getShopSettings();
  const owners = await tx.adminUser.findMany({
    where: { isActive: true, telegramId: { not: null }, role: { name: "owner" } },
    select: { telegramId: true },
  });

  const chatIds = new Set<string>(settings.adminNotifyChatIds);
  for (const o of owners) {
    if (o.telegramId !== null) chatIds.add(o.telegramId.toString());
  }

  for (const idStr of chatIds) {
    if (!/^-?\d+$/.test(idStr)) continue;
    await queueNotification(tx, {
      dedupeKey: `${params.dedupeKeyPrefix}:${idStr}`,
      chatId: BigInt(idStr),
      text: params.text,
    });
  }
}

type ClaimedRow = {
  id: string;
  chatId: bigint;
  text: string;
  attempts: number;
};

/**
 * Claims due notifications from PostgreSQL using SKIP LOCKED and sends them.
 * Never throws; failures stay in NotificationLog for safe retry on future requests.
 */
export async function flushPendingNotifications(limit = 15): Promise<number> {
  let sentCount = 0;
  try {
    const claimed = await db.$queryRaw<ClaimedRow[]>`
      UPDATE "NotificationLog"
      SET "status" = 'SENDING',
          "attempts" = "attempts" + 1,
          "nextAttemptAt" = NOW() + INTERVAL '2 minutes'
      WHERE "id" IN (
        SELECT "id"
        FROM "NotificationLog"
        WHERE (
          "status" IN ('PENDING', 'FAILED') AND "attempts" < 5 AND "nextAttemptAt" <= NOW()
        ) OR (
          "status" = 'SENDING' AND "attempts" < 5 AND "nextAttemptAt" <= NOW()
        )
        ORDER BY "createdAt" ASC
        LIMIT ${limit}
        FOR UPDATE SKIP LOCKED
      )
      RETURNING "id", "chatId", "text", "attempts"
    `;

    for (const row of claimed) {
      try {
        await callTelegram("sendMessage", {
          chat_id: Number(row.chatId),
          text: row.text,
        });
        await db.notificationLog.update({
          where: { id: row.id },
          data: { status: "SENT", sentAt: new Date(), lastError: null },
        });
        sentCount++;
      } catch (err) {
        const msg = err instanceof Error ? err.message.slice(0, 200) : "Send failed";
        const delaySeconds = Math.min(900, 30 * Math.pow(2, row.attempts - 1));
        await db.notificationLog.update({
          where: { id: row.id },
          data: {
            status: "FAILED",
            lastError: msg,
            nextAttemptAt: new Date(Date.now() + delaySeconds * 1000),
          },
        });
      }
    }
  } catch {
    // Outbox flush must never break caller requests.
  }
  return sentCount;
}
