"use client";

import { Line, type LineProps } from "@react-three/drei";
import { useLayoutEffect, useRef } from "react";
import type { Line2, LineSegments2 } from "three-stdlib";
import { boundLineGeometryInstances } from "./boundedLineGeometry";

/** Same line appearance, with an explicit instance count independent of render order. */
export function BoundedLine(props: LineProps) {
  const line = useRef<Line2 | LineSegments2>(null);
  const { points, segments, vertexColors } = props;
  useLayoutEffect(() => {
    if (line.current) boundLineGeometryInstances(line.current.geometry);
    // These are drei Line's geometry dependencies; child geometry is attached first.
  }, [points, segments, vertexColors]);
  return <Line {...props} ref={line} />;
}
