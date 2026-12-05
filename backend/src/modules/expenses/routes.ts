import { Router } from "express";
import { z } from "zod";
import { db } from "../../database/db.js";
import { requireStaff } from "../../middleware/auth.js";
import { recordAudit } from "../../utils/audit.js";
import { ok } from "../../utils/http.js";
import { clientIp } from "../../utils/ip.js";

export const expensesRouter = Router();

const createExpenseSchema = z.strictObject({
  category: z.string().trim().min(1).max(80),
  amount: z.coerce.number().positive().max(10_000_000),
  description: z.string().trim().max(300).nullable().optional(),
  spentOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

expensesRouter.get("/", requireStaff(["expenses.manage", "reports.view"]), async (req, res) => {
  const from = typeof req.query.from === "string" && req.query.from
    ? z.string().regex(/^\d{4}-\d{2}-\d{2}$/).parse(req.query.from)
    : undefined;
  const to = typeof req.query.to === "string" && req.query.to
    ? z.string().regex(/^\d{4}-\d{2}-\d{2}$/).parse(req.query.to)
    : undefined;

  const rows = await db.expense.findMany({
    where:
      from || to
        ? {
            spentOn: {
              ...(from ? { gte: new Date(`${from}T00:00:00.000Z`) } : {}),
              ...(to ? { lte: new Date(`${to}T00:00:00.000Z`) } : {}),
            },
          }
        : undefined,
    orderBy: [{ spentOn: "desc" }, { createdAt: "desc" }],
    take: 200,
  });

  res.json(
    ok(
      rows.map((e) => ({
        id: e.id,
        category: e.category,
        amount: e.amount.toString(),
        description: e.description,
        spentOn: e.spentOn.toISOString().slice(0, 10),
        createdAt: e.createdAt.toISOString(),
      })),
    ),
  );
});

expensesRouter.post("/", requireStaff("expenses.manage"), async (req, res) => {
  const body = createExpenseSchema.parse(req.body);
  const created = await db.$transaction(async (tx) => {
    const exp = await tx.expense.create({
      data: {
        category: body.category,
        amount: body.amount.toFixed(2),
        description: body.description ?? null,
        spentOn: new Date(`${body.spentOn}T00:00:00.000Z`),
        createdById: res.locals.staff.id,
      },
    });
    await recordAudit(tx, {
      actorId: res.locals.staff.id,
      action: "EXPENSE_CREATED",
      entity: "Expense",
      entityId: exp.id,
      details: { category: exp.category, amount: exp.amount.toString(), spentOn: body.spentOn },
      ip: clientIp(req),
    });
    return exp;
  });

  res.status(201).json(
    ok({
      id: created.id,
      category: created.category,
      amount: created.amount.toString(),
      description: created.description,
      spentOn: created.spentOn.toISOString().slice(0, 10),
      createdAt: created.createdAt.toISOString(),
    }),
  );
});

expensesRouter.delete("/:id", requireStaff("expenses.manage"), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  await db.$transaction(async (tx) => {
    await tx.expense.delete({ where: { id } });
    await recordAudit(tx, {
      actorId: res.locals.staff.id,
      action: "EXPENSE_DELETED",
      entity: "Expense",
      entityId: id,
      ip: clientIp(req),
    });
  });
  res.json(ok(null));
});
