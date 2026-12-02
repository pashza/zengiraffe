import { useEffect, useRef } from 'react';
import { LM } from '@/posture/landmarks';
import type { Point3 } from '@/posture/types';

const EDGES: [number, number][] = [
  [LM.LEFT_SHOULDER, LM.RIGHT_SHOULDER],
  [LM.LEFT_SHOULDER, LM.LEFT_ELBOW],
  [LM.LEFT_ELBOW, LM.LEFT_WRIST],
  [LM.RIGHT_SHOULDER, LM.RIGHT_ELBOW],
  [LM.RIGHT_ELBOW, LM.RIGHT_WRIST],
  [LM.LEFT_SHOULDER, LM.LEFT_HIP],
  [LM.RIGHT_SHOULDER, LM.RIGHT_HIP],
  [LM.LEFT_HIP, LM.RIGHT_HIP],
  [LM.NOSE, LM.LEFT_SHOULDER],
  [LM.NOSE, LM.RIGHT_SHOULDER],
  [LM.LEFT_EAR, LM.LEFT_SHOULDER],
  [LM.RIGHT_EAR, LM.RIGHT_SHOULDER],
  [LM.LEFT_EYE, LM.RIGHT_EYE],
];

interface Props {
  landmarks: Point3[] | null;
  width: number;
  height: number;
  mirror?: boolean;
  color?: string;
}

export function SkeletonOverlay({
  landmarks,
  width,
  height,
  mirror = true,
  color = '#e8a838',
}: Props) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    canvas.width = width;
    canvas.height = height;
    ctx.clearRect(0, 0, width, height);
    if (!landmarks?.length) return;

    const mapX = (x: number) => (mirror ? 1 - x : x) * width;
    const mapY = (y: number) => y * height;

    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';

    for (const [a, b] of EDGES) {
      const pa = landmarks[a];
      const pb = landmarks[b];
      if (!pa || !pb) continue;
      if ((pa.visibility ?? 1) < 0.3 || (pb.visibility ?? 1) < 0.3) continue;
      ctx.beginPath();
      ctx.moveTo(mapX(pa.x), mapY(pa.y));
      ctx.lineTo(mapX(pb.x), mapY(pb.y));
      ctx.stroke();
    }

    for (const p of landmarks) {
      if ((p.visibility ?? 1) < 0.3) continue;
      ctx.beginPath();
      ctx.arc(mapX(p.x), mapY(p.y), 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }, [landmarks, width, height, mirror, color]);

  return (
    <canvas
      ref={ref}
      className="pointer-events-none absolute inset-0 h-full w-full"
      style={{ transform: 'none' }}
    />
  );
}
