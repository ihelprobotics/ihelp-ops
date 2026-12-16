export function LoadingIndicator({ label }: { label: string }) {
  return (
    <div className="loading-indicator" role="status">
      <span className="loading-circle" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}
