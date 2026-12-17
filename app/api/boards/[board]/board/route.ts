// GET  /api/boards/<board>/board[?rev=n]  — the whole board, or { unchanged } when rev is current.
// POST /api/boards/<board>/board          — { ops: [...] } field-level edits, or { seed } once.
//
// <board> is one of PLAN_BOARDS (app/lib/plan-boards.ts): mitra, sentinel, spatialcast.
//
// Any signed-in person may edit the plan. What they cannot do is type a status
// for a task that has been started in Ops, or write its link — the store drops
// both (app/lib/plan-store.ts), so a stale tab cannot do it either.

import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { requireDashboardApiSession } from "@/app/lib/dashboard-api-session";
import { readBoard, revision, seed, applyOps } from "@/app/lib/plan-store";
import { planBoard, unknownBoard } from "@/app/lib/plan-boards";
import { archivedPlan } from "@/app/lib/plan-document";
import { canPlan } from "@/app/lib/roles";

export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };

type Ctx = { params: Promise<{ board: string }> };

export const GET = auth(async (req, { params }: Ctx) => {
  const session = requireDashboardApiSession(req.auth);
  if (session instanceof Response) return session;
  const { board: key } = await params;
  const board = planBoard(key);
  if (!board) return NextResponse.json({ error: unknownBoard(key) }, { status: 404, headers: noStore });
  try {
    const want = new URL(req.url).searchParams.get("rev");
    if (want != null) {
      const { rev } = await revision(board.key);
      if (Number(want) === rev) return NextResponse.json({ rev, unchanged: true }, { headers: noStore });
    }
    return NextResponse.json(await readBoard(board.key), { headers: noStore });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message ?? String(e) }, { status: 503, headers: noStore });
  }
});

export const POST = auth(async (req, { params }: Ctx) => {
  const session = requireDashboardApiSession(req.auth);
  if (session instanceof Response) return session;
  const { board: key } = await params;
  const board = planBoard(key);
  if (!board) return NextResponse.json({ error: unknownBoard(key) }, { status: 404, headers: noStore });
  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "The request body is not JSON." }, { status: 400, headers: noStore });
  }
  try {
    if (body?.seed) {
      if (!canPlan(session.user.role)) return NextResponse.json({ error: "Only a lead, CTO or founder may initialize an empty project plan." }, { status: 403, headers: noStore });
      if ((await revision(board.key)).seeded) return NextResponse.json({ ok: true }, { headers: noStore });
      await seed(board.key, await archivedPlan(board.key));
      return NextResponse.json({ ok: true }, { headers: noStore });
    }
    if (!Array.isArray(body?.ops) || body.ops.length > 100) {
      return NextResponse.json({ error: "Send { ops: [...] } with at most 100 plan edits." }, { status: 400, headers: noStore });
    }
    if (!(await revision(board.key)).seeded) return NextResponse.json({ error: "Load the project plan before editing it." }, { status: 409, headers: noStore });
    const results = await applyOps(board.key, body.ops);
    const { rev } = await revision(board.key);
    return NextResponse.json({ rev, results }, { headers: noStore });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message ?? String(e) }, { status: 503, headers: noStore });
  }
});
