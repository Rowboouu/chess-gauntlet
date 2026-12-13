interface TitleProps {
  size?: "lg" | "sm";
}

export function Title({ size = "lg" }: TitleProps) {
  if (size === "sm") {
    return <span className="font-brand text-sm font-bold tracking-tight text-foreground sm:text-base">Chess Gauntlet</span>;
  }
  return (
    <span className="font-brand block text-4xl leading-tight font-bold tracking-tight text-foreground sm:text-6xl">
      Chess Gauntlet
    </span>
  );
}
