import Image from "next/image";

type LogoVariant = "transparent" | "dark" | "blue" | "white";

const logoSources: Record<LogoVariant, string> = {
  transparent: "/logo-tight.png",
  dark: "/logo-dark.png",
  blue: "/logo-blue.png",
  white: "/logo-white.png",
};

export default function BrandLogo({
  variant = "transparent",
}: {
  variant?: LogoVariant;
}) {
  return (
    <Image
      src={logoSources[variant]}
      alt="Bizora"
      width={1102}
      height={318}
      className="brand-logo"
      sizes="144px"
      preload
      unoptimized
    />
  );
}
