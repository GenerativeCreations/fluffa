import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import MatchLab from './preview';

export default function MatchLabPage() {
  if (process.env.NODE_ENV === 'production') notFound();
  return <Suspense fallback={<p>Preparing the match studio…</p>}><MatchLab /></Suspense>;
}
