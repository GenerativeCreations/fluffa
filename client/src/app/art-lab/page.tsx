import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import ArtLab from './preview';

export default function ArtLabPage() {
  if (process.env.NODE_ENV === 'production') notFound();
  return <Suspense fallback={<p>Preparing the animal studio…</p>}><ArtLab /></Suspense>;
}
