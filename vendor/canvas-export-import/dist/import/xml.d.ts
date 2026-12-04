/**
 * Минимальный строгий XML-парсер для SVG (изоморфный, без DOM).
 * DOCTYPE/ENTITY запрещены (защита от XXE и «billion laughs»).
 */
export interface XmlElement {
    name: string;
    attrs: Record<string, string>;
    children: XmlNode[];
}
export type XmlNode = XmlElement | string;
export declare class XmlParseError extends Error {
}
export interface XmlLimits {
    maxDepth: number;
    maxElements: number;
}
export declare function decodeEntities(s: string): string;
export declare function parseXml(src: string, limits?: XmlLimits): XmlElement;
export declare function serializeXml(el: XmlElement): string;
//# sourceMappingURL=xml.d.ts.map