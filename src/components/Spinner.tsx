// Petite icône de chargement : un arc qui tourne, plein d'un côté et qui s'efface de l'autre.
export default function Spinner({ size = 18, label = "Chargement" }: { size?: number; label?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" role="status" aria-label={label} className="animate-spin text-gold motion-reduce:animate-none">
      <defs>
        <linearGradient id="spin-fade" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity="1" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d="M12 3a9 9 0 1 0 9 9" fill="none" stroke="url(#spin-fade)" strokeWidth="3" strokeLinecap="round" />
      <path d="M12 3a9 9 0 0 1 4.5 1.2" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}
