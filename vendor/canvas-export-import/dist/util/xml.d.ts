/** Экранирование текста/атрибута для XML (и удаление недопустимых в XML символов). */
export declare function escapeXml(s: string): string;
/** Компактная запись числа для SVG/CSS: до 3 знаков, без -0 и экспоненты (|n| ≤ 1e9). */
export declare function fmt(n: number, digits?: number): string;
export declare function attrs(a: Record<string, string | number | undefined | null | false>): string;
//# sourceMappingURL=xml.d.ts.map