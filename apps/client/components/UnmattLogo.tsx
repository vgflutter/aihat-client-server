type UnmattLogoProps = {
  alt?: string;
  className?: string;
};

export default function UnmattLogo({
  alt = "unmatt",
  className = "",
}: UnmattLogoProps) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/unmatt-logo.svg"
      alt={alt}
      width={102}
      height={30}
      style={{ width: 102, height: 30 }}
      className={`block shrink-0 ${className}`}
    />
  );
}
