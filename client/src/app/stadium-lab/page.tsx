import { notFound } from "next/navigation";
import { Suspense } from "react";
import StadiumLab from "./preview";

export default function StadiumLabPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <Suspense fallback={<p>Preparing the stadium studio…</p>}><StadiumLab /></Suspense>;
}
