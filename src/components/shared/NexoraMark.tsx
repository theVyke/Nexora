import { cn } from '@/lib/utils';

const patamar =
  'M24 56 Q24 24 56 24 H176 Q204 24 204 52 V92 H112 V124 H24 Z ' +
  'M232 132 V200 Q232 232 200 232 H80 Q52 232 52 204 V164 H144 V132 Z';

const patamarSmall =
  'M16 48 Q16 16 48 16 H176 Q208 16 208 48 V80 H112 V112 H16 Z ' +
  'M240 144 V208 Q240 240 208 240 H80 Q48 240 48 208 V176 H144 V144 Z';

export interface NexoraMarkProps {
  size?: number;
  className?: string;
}

export function NexoraMark({ size = 20, className }: NexoraMarkProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 256 256"
      fill="var(--nexora-primary)"
      aria-hidden="true"
      className={cn('shrink-0', className)}
    >
      <path d={size < 24 ? patamarSmall : patamar} />
    </svg>
  );
}
