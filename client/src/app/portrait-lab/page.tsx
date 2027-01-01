import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import PortraitLab from './preview';

export default function PortraitLabPage() {
  if (process.env.NODE_ENV === 'production') notFound();
  return <Suspense fallback={<p>Preparing the portrait studio…</p>}><PortraitLab /></Suspense>;
}
