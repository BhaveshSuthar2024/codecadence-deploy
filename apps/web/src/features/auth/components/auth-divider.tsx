export function AuthDivider() {
  return (
    <div className="my-6 flex items-center gap-4" role="separator" aria-label="or">
      <span className="h-px flex-1 bg-[#E7E5E0]" />
      <span className="text-xs font-medium text-[#6B6B6B]">OR</span>
      <span className="h-px flex-1 bg-[#E7E5E0]" />
    </div>
  );
}
