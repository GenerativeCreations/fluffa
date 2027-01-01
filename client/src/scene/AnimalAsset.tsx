"use client";
/* eslint-disable react-hooks/immutability -- Private Three.js objects and explicit pose refs are imperative animation resources, not immutable React data. */

import { useGLTF } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { Component, useLayoutEffect, useMemo, useRef, type ReactNode, type RefObject } from "react";
import * as THREE from "three";
import type { Kit } from "@/state/countries";
import { createAnimalAssetInstance, disposeAnimalAssetInstance, setAnimalAssetAppearance } from "./animalAssetInstance";
import { getAnimalAssetBatch, type AnimalAssetBatchRegistration } from "./animalAssetBatch";

export interface AnimalPoseRefs {
  upper: RefObject<THREE.Group | null>;
  head: RefObject<THREE.Group | null>;
  legL: RefObject<THREE.Group | null>;
  legR: RefObject<THREE.Group | null>;
  armL: RefObject<THREE.Group | null>;
  armR: RefObject<THREE.Group | null>;
  eyes: RefObject<THREE.Group | null>;
  ears: RefObject<THREE.Group | null>;
  tail: RefObject<THREE.Group | null>;
  pupils: RefObject<(THREE.Group | null)[]>;
  brows: RefObject<(THREE.Group | null)[]>;
}

/** An unavailable/invalid optional asset never removes a playable animal. */
export class AnimalAssetBoundary extends Component<{ children: ReactNode; fallback: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: Error) { console.warn("Animal asset unavailable; using procedural model.", error.message); }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

/** Geometry is cached by useGLTF; nodes/materials are private to each player's kit and pose. */
export function AnimalAsset({ url, kit, pose, numberMap, onReady }: { url: string; kit: Kit; pose: AnimalPoseRefs; numberMap: THREE.Texture | null; onReady?: () => void }) {
  const { scene: source } = useGLTF(url);
  const target = useThree(state => state.scene);
  const instance = useMemo(() => createAnimalAssetInstance(source, "batched"), [source]);
  const registration = useRef<AnimalAssetBatchRegistration | null>(null);

  useLayoutEffect(() => {
    const batch = getAnimalAssetBatch(target, source);
    registration.current = batch.register(instance, kit);
    return () => {
      batch.unregister(registration.current!);
      registration.current = null;
    };
  }, [instance, kit, source, target]);

  useFrame(() => {
    const current = registration.current;
    current?.batch.sync(current);
  });

  useLayoutEffect(() => {
    setAnimalAssetAppearance(instance, kit, numberMap);
    const current = registration.current;
    if (current) current.batch.setAppearance(current, kit);
  }, [instance, kit, numberMap]);

  useLayoutEffect(() => {
    for (const key of Object.keys(instance.nodes) as (keyof typeof instance.nodes)[]) pose[key].current = instance.nodes[key];
    pose.eyes.current = instance.eyes;
    pose.ears.current = instance.ears;
    pose.pupils.current = instance.pupils;
    pose.brows.current = instance.brows;
    return () => {
      for (const key of Object.keys(instance.nodes) as (keyof typeof instance.nodes)[]) if (pose[key].current === instance.nodes[key]) pose[key].current = null;
      if (pose.eyes.current === instance.eyes) pose.eyes.current = null;
      if (pose.ears.current === instance.ears) pose.ears.current = null;
      if (pose.pupils.current === instance.pupils) pose.pupils.current = [];
      if (pose.brows.current === instance.brows) pose.brows.current = [];
    };
  }, [instance, pose]);

  useLayoutEffect(() => () => disposeAnimalAssetInstance(instance), [instance]);

  // All loader/rig/batch setup above must succeed before a studio claims a hero.
  useLayoutEffect(() => { onReady?.(); }, [instance, onReady]);

  return <primitive object={instance.scene} dispose={null} />;
}
