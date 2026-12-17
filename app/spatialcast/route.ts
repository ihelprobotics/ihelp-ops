import { servePlanDocument } from "@/app/lib/plan-document";

export const dynamic = "force-dynamic";
export const GET = () => servePlanDocument("spatialcast");
