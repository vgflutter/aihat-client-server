type BrandProgressBarProps = {
  size?: "xs" | "sm" | "md" | "lg";
  className?: string;
  label?: string;
};

const SIZE_CLS: Record<NonNullable<BrandProgressBarProps["size"]>, string> = {
  xs: "h-0.5",
  sm: "h-1",
  md: "h-1.5",
  lg: "h-2",
};

export default function BrandProgressBar({
  size = "md",
  className = "",
  label,
}: BrandProgressBarProps) {
  return (
    <div
      className={[
        "overflow-hidden rounded-full bg-[rgba(255,255,255,.08)]",
        SIZE_CLS[size],
        className,
      ].join(" ")}
      role={label ? "progressbar" : undefined}
      aria-label={label}
      aria-valuetext={label ? "loading" : undefined}
      aria-hidden={label ? undefined : true}
    >
      <div className="h-full w-1/2 rounded-full bg-[linear-gradient(90deg,var(--brand-green),var(--brand-blue),var(--brand-green))] motion-safe:animate-[unmattLoaderSweep_1.35s_ease-in-out_infinite] motion-reduce:w-full" />
    </div>
  );
}
