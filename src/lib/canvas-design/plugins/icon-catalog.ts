/** Формат офлайн-каталога иконок. Тела — SVG-фрагменты, без запросов наружу. */
export type IconSetFile = {
  prefix: string;
  width: number;
  height: number;
  icons: Record<string, string>;
  aliases?: Record<string, string>;
};
