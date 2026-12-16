import { Group, Rect, Line, Shape, Circle, Path } from "react-konva";

// Small line icons drawn on a 32×32 grid and scaled to `size`.
export function PillarIcon({ index, size, color }: { index: number; size: number; color: string }) {
  const stroke = { stroke: color, strokeWidth: 1.7, lineCap: "round" as const, lineJoin: "round" as const };
  return <Group scaleX={size / 32} scaleY={size / 32}>
    {index % 3 === 0 ? <>
      <Rect x={3} y={15} width={26} height={10} cornerRadius={2} {...stroke} />
      <Rect x={5} y={8} width={22} height={7} cornerRadius={2} {...stroke} />
      <Line points={[3, 29, 3, 25, 29, 25, 29, 29]} {...stroke} />
      <Line points={[16, 9, 16, 15]} {...stroke} />
    </> : index % 3 === 1 ? <>
      <Shape sceneFunc={(ctx, shape) => {
        ctx.beginPath(); ctx.moveTo(5, 27); ctx.bezierCurveTo(5, 10, 17, 3, 28, 3);
        ctx.bezierCurveTo(28, 18, 17, 28, 5, 27); ctx.closePath(); ctx.fillStrokeShape(shape);
      }} {...stroke} />
      <Line points={[3, 30, 23, 9]} {...stroke} />
    </> : <>
      <Line points={[16, 2, 28, 7, 27, 18, 23, 25, 16, 30, 9, 25, 5, 18, 4, 7]} closed {...stroke} />
      <Line points={[10, 15, 14, 19, 22, 11]} {...stroke} />
    </>}
  </Group>;
}

const line = (color: string, width = 1.9) =>
  ({ stroke: color, strokeWidth: width, lineCap: "round" as const, lineJoin: "round" as const });

export function PinIcon({ size, color, hole }: { size: number; color: string; hole: string }) {
  return <Group scaleX={size / 32} scaleY={size / 32}>
    <Path data="M16 30 C16 30 6 19 6 12 A10 10 0 0 1 26 12 C26 19 16 30 16 30 Z" fill={color} />
    <Circle x={16} y={12} radius={3.8} fill={hole} />
  </Group>;
}

export function PhoneIcon({ size, color }: { size: number; color: string }) {
  return <Group scaleX={size / 32} scaleY={size / 32}>
    <Path fill={color} data="M9.6 3.5 L13 3 L15.6 10 L12.8 12.6 C14.2 15.8 16.4 18.1 19.5 19.4 L22.1 16.6 L29 19.3 L28.5 22.6 C28.1 25.6 25.6 28 22.5 27.8 C13.3 27.2 4.9 18.8 4.3 9.6 C4.1 6.5 6.5 3.9 9.6 3.5 Z" />
  </Group>;
}

export function GlobeIcon({ size, color }: { size: number; color: string }) {
  const s = line(color, 1.8);
  return <Group scaleX={size / 32} scaleY={size / 32}>
    <Circle x={16} y={16} radius={12.5} {...s} />
    <Shape {...s} sceneFunc={(ctx, shape) => {
      ctx.beginPath(); ctx.ellipse(16, 16, 5.6, 12.5, 0, 0, Math.PI * 2); ctx.fillStrokeShape(shape);
    }} />
    <Line points={[3.5, 16, 28.5, 16]} {...s} />
    <Line points={[5.5, 9.5, 26.5, 9.5]} {...s} />
    <Line points={[5.5, 22.5, 26.5, 22.5]} {...s} />
  </Group>;
}
