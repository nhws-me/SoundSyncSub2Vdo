export function LayoutWireframe({ id }: { id: string }) {
  return (
    <svg
      width="20"
      height="14"
      viewBox="0 0 20 14"
      aria-hidden="true"
      style={{ flexShrink: 0, opacity: 0.85 }}
    >
      <rect
        x="0.5"
        y="0.5"
        width="19"
        height="13"
        rx="1.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1"
      />
      {(id === "card" || id === "card-left") && (
        <>
          <rect x="2" y="2" width="6.5" height="10" rx="1" fill="currentColor" opacity="0.55" />
          <line x1="10.5" y1="5" x2="17.5" y2="5" stroke="currentColor" strokeWidth="1.2" />
          <line x1="10.5" y1="8.5" x2="16" y2="8.5" stroke="currentColor" strokeWidth="1.2" />
        </>
      )}
      {id === "card-right" && (
        <>
          <rect x="11.5" y="2" width="6.5" height="10" rx="1" fill="currentColor" opacity="0.55" />
          <line x1="2.5" y1="5" x2="9.5" y2="5" stroke="currentColor" strokeWidth="1.2" />
          <line x1="2.5" y1="8.5" x2="8" y2="8.5" stroke="currentColor" strokeWidth="1.2" />
        </>
      )}
      {id === "card-top" && (
        <>
          <rect x="2.5" y="2" width="15" height="5" rx="1" fill="currentColor" opacity="0.55" />
          <line x1="4" y1="9.5" x2="16" y2="9.5" stroke="currentColor" strokeWidth="1.2" />
          <line x1="6" y1="11.5" x2="14" y2="11.5" stroke="currentColor" strokeWidth="1.2" />
        </>
      )}
      {id === "mini-top" && (
        <>
          <rect x="7" y="1.8" width="6" height="4" rx="0.8" fill="currentColor" opacity="0.55" />
          <line x1="3.5" y1="8.5" x2="16.5" y2="8.5" stroke="currentColor" strokeWidth="1.2" />
          <line x1="5.5" y1="11" x2="14.5" y2="11" stroke="currentColor" strokeWidth="1.2" />
        </>
      )}
      {id === "full-bg" && (
        <>
          <rect x="1.5" y="1.5" width="17" height="11" rx="1" fill="currentColor" opacity="0.3" />
          <line x1="4" y1="8.5" x2="16" y2="8.5" stroke="currentColor" strokeWidth="1.4" />
          <line x1="6" y1="11" x2="14" y2="11" stroke="currentColor" strokeWidth="1.2" />
        </>
      )}
      {id === "full-bg-blur" && (
        <>
          <rect x="1.5" y="1.5" width="17" height="11" rx="1" fill="currentColor" opacity="0.16" />
          <circle cx="6.5" cy="5.5" r="2.2" fill="currentColor" opacity="0.22" />
          <circle cx="13.5" cy="5" r="2.6" fill="currentColor" opacity="0.18" />
          <line x1="4" y1="8.5" x2="16" y2="8.5" stroke="currentColor" strokeWidth="1.4" />
          <line x1="6" y1="11" x2="14" y2="11" stroke="currentColor" strokeWidth="1.2" />
        </>
      )}
      {(id === "blend" ||
        (id !== "card" &&
          id !== "card-left" &&
          id !== "card-right" &&
          id !== "card-top" &&
          id !== "mini-top" &&
          id !== "full-bg" &&
          id !== "full-bg-blur")) && (
        <>
          <circle cx="10" cy="6" r="4" fill="currentColor" opacity="0.28" />
          <line x1="4" y1="6" x2="16" y2="6" stroke="currentColor" strokeWidth="1.3" />
          <line x1="6" y1="9" x2="14" y2="9" stroke="currentColor" strokeWidth="1.2" />
        </>
      )}
    </svg>
  );
}
